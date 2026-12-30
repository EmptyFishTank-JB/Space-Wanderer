// The controller's bindings: every function the game has, in each place you
// can be (walking, the ship or skiff, the rover, on foot, the menus, the
// galaxy map), on a button, a combo (modifiers held, then a button), or a
// stick or trigger. The defaults follow Elite Dangerous's controller layout
// as the player set it up (B, A, X and Y as modifiers with the D-pad, the
// D-pad alone for power, RT to fire, the bumpers on the throttle); any of them
// can be changed or cleared on the Controls screen (pause, then Controls), and
// they're kept in the browser. Also here: invert Y, for the flight's pitch and
// every look.
//
// A button that is the modifier of a combo in a place still does its own
// thing there, on release, if no combo was used while it was held. Of the
// combos that match, only the most specific acts (B+RS+D-LEFT, not B+D-LEFT).
import { backdrop, PX, PY, UW, UH } from '../render/ui.js';
import { ptrReset, ptrOffer, drawPointer, textBox } from './ptrcursor.js';
import { pad, BTN, RESPONSE, shape } from './gamepad.js';
import { W, W_BASE, H, rect, text, textWidth, disc, sep, setHintFn, heading, wrapPx, cutPx } from '../render/gfx.js';
import { panel } from '../flight/panels.js';
import { haptics, LEVELS as RUMBLE_LEVELS, DEFAULT_LEVEL as RUMBLE_DEFAULT } from './haptics.js';
import { migrateControls } from '../persist/rename-drives.js';

const KEY = 'terrarium.controls';
const VERSION = 2; // the Elite layout; bindings saved under the old one are set aside
/**
 * The ship's keyboard layout, by revision (saved as `kv`). 1 (and none saved): A/D yaw, the arrows pitch and roll, R/F or
 * Space/C thrust. 2: the layout before the Elite binds, restored: A/D roll, the arrows pitch and yaw, Space and C thrust.
 * Keys saved as exactly revision 1's defaults, all of them, were never customized and move to the new defaults;
 * any other saved keys are the player's own and stay.
 */
export const KEYS_REV = 2;
export const SHIP_KEYS_REV1 = {
  'ship.kPitchUp': ['ArrowUp', null], 'ship.kPitchDown': ['ArrowDown', null], 'ship.kRollLeft': ['ArrowLeft', null], 'ship.kRollRight': ['ArrowRight', null],
  'ship.kYawLeft': ['a', null], 'ship.kYawRight': ['d', null], 'ship.kLeft': ['q', null], 'ship.kRight': ['e', null],
  'ship.kUp': ['r', ' '], 'ship.kDown': ['f', 'c'],
};
/** Whether saved keys are the old defaults throughout (a missing entry is its default too). */
export const shipKeysUncustomized = (keys) => !keys || Object.entries(SHIP_KEYS_REV1).every(([id, d]) => { const v = keys[id]; return !Array.isArray(v) || ((v[0] ?? null) === d[0] && (v[1] ?? null) === d[1]); });
const B = BTN;
/** A binding: the last button pressed while the ones before it are held. */
const k = (...bs) => ({ mods: bs.slice(0, -1), b: bs[bs.length - 1] });

/** The places, in the order the Controls screen shows them. */
export const PLACES = [['walk', 'WALKING'], ['ship', 'SHIP AND SKIFF'], ['rover', 'ROVER'], ['speeder', 'SPEEDER'], ['suit', 'ON FOOT'], ['cam', 'FREE CAMERA'], ['map', 'GALAXY MAP'], ['fss', 'SCANNER'], ['menu', 'MENUS']];
/** Whether a controls page is on foot (its invert Y the first-person one). */
const onFoot = (ui) => ['walk', 'suit'].includes(PLACES[ui.place][0]);
/** The invert setting a page's first row flips: the free camera's is the look's own Y (free look's), on foot the walk's, else the flight's. */
const invertKey = (ui) => (PLACES[ui.place][0] === 'cam' ? 'invertLookY' : onFoot(ui) ? 'invertWalk' : 'invertFly');

/** Every button function: id, place, what it does, its default (null: none). `hold` ones act while held. */
export const ACTIONS = [
  ['walk.use', 'walk', 'Use, open, climb up (E)', k(B.X)], ['walk.down', 'walk', 'Climb down, drop through (Q)', k(B.B)], ['walk.crouch', 'walk', 'Crouch', k(B.DOWN)],
  ['walk.run', 'walk', 'Run (on, off)', k(B.LS)], ['walk.plan', 'walk', 'Deck plan', k(B.X, B.RB)], ['walk.find', 'walk', 'Find the traveler', k(B.X, B.LB)],
  ['walk.shutters', 'walk', 'Every shutter', k(B.X, B.RIGHT)], ['walk.help', 'walk', 'Help', k(B.X, B.UP)], ['walk.pause', 'walk', 'Pause', k(B.START)],
  // on a job inside a site (src/ui/infiltrate.js): the weapon, grenades, the medkit
  ['walk.fire', 'walk', 'Fire (hold)', k(B.RT), true], ['walk.throw', 'walk', 'Throw a grenade', k(B.RB)], ['walk.reload', 'walk', 'Reload', k(B.Y)],
  ['walk.arm', 'walk', 'Next weapon', k(B.UP)], ['walk.grenade', 'walk', 'Next grenade', k(B.RIGHT)], ['walk.medkit', 'walk', 'Use a medkit', k(B.LEFT)],

  ['ship.fire', 'ship', 'Fire (hold)', k(B.RT), true], ['ship.boost', 'ship', 'Boost', k(B.B)],
  // the Redline Burn (src/flight/redline.js): B, the boost's button, held with Y, the drive's: the main drive pushed past its limit, lit at will in a gas giant's air
  // (a fast climb out; the rescue deep down); B with X, the REDLINE VENT. The ids are the ones saved bindings have (the labels changed 2026-12-29, the owner: the wheel cut
  // both to "REDLINE BURN", one with an O that read as a 0); SHORT_LABEL names them apart on the wheel
  ['ship.redline', 'ship', 'REDLINE BURN: light or cut (the main drive past its limit: a fast climb out of a gas giant\'s air, for fuel and heat)', k(B.B, B.Y)], ['ship.redlineAbort', 'ship', 'REDLINE VENT: dump the heat (cuts the burn; only while it burns or the drive is hot; marks the coils and hull)', k(B.B, B.X)],
  ['ship.drive', 'ship', 'Hyperspace when lined up with a jump, else gravity drive', k(B.Y)], ['ship.gravity', 'ship', 'Gravity drive only', k(B.Y, B.DOWN)], ['ship.jump', 'ship', 'Hyperspace jump only', null],
  ['ship.thrUp', 'ship', 'Throttle up (hold)', k(B.RB), true], ['ship.thrDown', 'ship', 'Throttle down, reverse (hold)', k(B.LB), true], ['ship.stop', 'ship', 'Cut the throttle', k(B.LB, B.RB)],
  ['ship.ahead', 'ship', 'Target ahead', k(B.A)], ['ship.next', 'ship', 'Next target', k(B.A, B.RIGHT)], ['ship.prev', 'ship', 'Previous target', k(B.A, B.LEFT)],
  ['ship.threat', 'ship', 'Highest threat', k(B.A, B.UP)], ['ship.hostile', 'ship', 'Next hostile', k(B.A, B.DOWN)],
  ['ship.pipSys', 'ship', 'Power to systems (shields)', k(B.LEFT)], ['ship.pipEng', 'ship', 'Power to engines', k(B.UP)], ['ship.pipWep', 'ship', 'Power to weapons', k(B.RIGHT)], ['ship.pipReset', 'ship', 'Power balanced', k(B.DOWN)],
  ['ship.nav', 'ship', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['ship.galaxy', 'ship', 'Galaxy map', k(B.Y, B.LEFT)], ['ship.sysmap', 'ship', 'System map', k(B.Y, B.RIGHT)],
  ['ship.dock', 'ship', 'Request docking (skiff: dock); take over from the computer', k(B.RS, B.LEFT)], ['ship.dockpc', 'ship', 'Docking computer on, off', k(B.RS, B.DOWN)],
  ['ship.comms', 'ship', 'The comms panel (messages)', k(B.X, B.UP)], ['ship.role', 'ship', 'The role panel (helm, crew, vehicles)', k(B.X, B.DOWN)],
  ['ship.msglog', 'ship', 'The message log (every line the HUD showed: the comms panel\'s LOG tab)', k(B.X, B.A)],
  ['ship.gear', 'ship', 'Landing gear', k(B.B, B.DOWN)], ['ship.view', 'ship', 'View: the bridge, or behind (unbound on the pad: its combination went to the free camera)', null], ['ship.look', 'ship', 'Free look (again: look ahead)', k(B.RS)], ['ship.freecam', 'ship', 'Free camera (again: back)', k(B.B, B.RIGHT)],
  ['ship.alt', 'ship', 'Left stick: thrust sideways and up, or back', k(B.LS)], ['ship.orbits', 'ship', 'Orbit and gravity well lines', k(B.Y, B.UP)], ['ship.help', 'ship', 'Help', k(B.Y, B.LB)],
  ['ship.leave', 'ship', 'Leave the seat (skiff: at the ship)', k(B.BACK)], ['ship.start', 'ship', 'Pause (docked, in free look: services)', k(B.START)],
  ['ship.right', 'ship', 'The ship\'s panel (status, modules, inventory, functions)', k(B.X, B.RIGHT)], ['ship.fa', 'ship', 'Flight assist on, off', k(B.B, B.LB)],
  ['ship.hatch', 'ship', 'Cargo scoop out, in', k(B.B, B.UP)], ['ship.launch', 'ship', 'Launch: off the pad, or up off the ground', k(B.RS, B.UP)],
  ['ship.rover', 'ship', 'The Beetle: deploy it when landed, recall it when it is parked near', k(B.RS, B.A)],
  ['ship.lights', 'ship', 'Ship lights on, off', k(B.B, B.LEFT)], ['ship.nv', 'ship', 'Night vision on, off', k(B.B, B.RS, B.LEFT)],
  ['ship.groupNext', 'ship', 'Next fire group (A: lasers, B: mining laser)', k(B.X, B.RB)], ['ship.groupPrev', 'ship', 'Previous fire group', k(B.X, B.LB)],
  ['ship.fss', 'ship', 'The full-spectrum scanner (exploration)', k(B.Y, B.RB)], ['ship.probe', 'ship', 'Fire a surface mapping probe at the world targeted', k(B.LS, B.RIGHT)],
  ['ship.heatsink', 'ship', 'Heat sink', k(B.LS, B.A)], ['ship.chaff', 'ship', 'Chaff', k(B.LS, B.Y)], ['ship.cell', 'ship', 'Shield cell', k(B.LS, B.B)],
  ['ship.hudStyle', 'ship', 'HUD style: next (classic, console...)', k(B.LS, B.LEFT)],
  ['ship.ecm', 'ship', 'Electronic countermeasure', k(B.LS, B.X)], ['ship.silent', 'ship', 'Silent running on, off', k(B.LS, B.UP)],
  // the rest of the player's Elite binds for the ship: where its button is free here, the binds' own (otherwise none,
  // to be set on the Controls screen). Those marked so aren't in the game yet: they say so when pressed. The fighter
  // orders start unbound: the binds have them on the D-pad held with a bumper, which here would put the D-pad's power
  // on its release, or (the other way round) catch it while a bumper's held for the throttle.
  ['ship.fire2', 'ship', 'Secondary fire: the other fire group\'s weapon (hold)', k(B.LT), true], ['ship.hardpoints', 'ship', 'Hardpoints out, in', k(B.X)],
  ['ship.hostilePrev', 'ship', 'Previous hostile', k(B.LS, B.DOWN)], ['ship.routeNext', 'ship', 'Target the next system on the route', k(B.RS, B.RB)],
  ['ship.rotcorr', 'ship', 'Rotational correction on, off', k(B.B, B.RB)], ['ship.radarUp', 'ship', 'Scanner range up', k(B.LS, B.RB)], ['ship.radarDown', 'ship', 'Scanner range down', k(B.LS, B.LB)],
  ['ship.quickComms', 'ship', 'Quick comms (the comms panel)', null],
  ['ship.subNext', 'ship', 'Next subsystem of the target (drives, power plant, shields, weapons, sensors)', k(B.A, B.RB)], ['ship.subPrev', 'ship', 'Previous subsystem of the target', k(B.A, B.LB)],
  ['ship.wing1', 'ship', 'Target wingman 1 (not in the game yet)', null], ['ship.wing2', 'ship', 'Target wingman 2 (not in the game yet)', null], ['ship.wing3', 'ship', 'Target wingman 3 (not in the game yet)', null],
  ['ship.targetsTarget', 'ship', 'Target the target\'s target (not in the game yet)', null], ['ship.wingNav', 'ship', 'Wing nav lock (not in the game yet)', k(B.LB, B.RB, B.DOWN)],
  ['ship.hudMode', 'ship', 'HUD mode: combat, analysis (not in the game yet)', null], ['ship.codex', 'ship', 'Codex (not in the game yet)', null],
  ['ship.mic', 'ship', 'Microphone mute (not in the game yet)', null], ['ship.hmd', 'ship', 'Reset the headset\'s view (not in the game yet)', null],
  ['ship.orderDock', 'ship', 'Fighter: request dock (not in the game yet)', null], ['ship.orderDefend', 'ship', 'Fighter: defend (not in the game yet)', null],
  ['ship.orderAttack', 'ship', 'Fighter: engage at will (not in the game yet)', null], ['ship.orderFocus', 'ship', 'Fighter: attack my target (not in the game yet)', null],
  ['ship.orderHoldFire', 'ship', 'Fighter: hold fire (not in the game yet)', null], ['ship.orderHold', 'ship', 'Fighter: hold position (not in the game yet)', null],
  ['ship.orderFollow', 'ship', 'Fighter: follow me (not in the game yet)', null], ['ship.orders', 'ship', 'Fighter orders (not in the game yet)', null],
  ['ship.crewMode', 'ship', 'Multicrew: switch mode (not in the game yet)', null], ['ship.crewFire', 'ship', 'Multicrew: primary fire (not in the game yet)', null], ['ship.crewFire2', 'ship', 'Multicrew: secondary fire (not in the game yet)', null],

  ['rover.brake', 'rover', 'Handbrake on, off', k(B.B)], ['rover.ahead', 'rover', 'Target ahead', k(B.A)], ['rover.next', 'rover', 'Next target', k(B.A, B.RIGHT)],
  ['rover.stow', 'rover', 'Stow at the ship (at its lift); far from it, recall the ship (twice)', k(B.B, B.DOWN)], ['rover.view', 'rover', 'View (unbound on the pad: its combination went to the free camera)', null], ['rover.look', 'rover', 'Free look (again: look ahead)', k(B.RS)],
  ['rover.nav', 'rover', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['rover.sysmap', 'rover', 'System map', k(B.Y, B.RIGHT)], ['rover.help', 'rover', 'Help', k(B.Y, B.LB)], ['rover.leave', 'rover', 'Leave the seat (parked)', k(B.BACK)],
  ['rover.utility', 'rover', 'Swap roof utility at the lift', k(B.B, B.UP)],
  ['rover.lights', 'rover', 'Headlights on, off', k(B.B, B.LEFT)], ['rover.nv', 'rover', 'Night vision on, off', k(B.B, B.RS, B.LEFT)],
  // the rest of Elite's SRV binds (its Buggy section): the panels and maps, the power distributor on the D-pad, drive
  // assist, the vertical thrusters; and, not in the game yet, what needs a turret or a scoop on the Beetle
  ['rover.galaxy', 'rover', 'Galaxy map', k(B.Y, B.LEFT)], ['rover.comms', 'rover', 'The comms panel (messages)', k(B.X, B.UP)], ['rover.msglog', 'rover', 'The message log (every line the HUD showed: the comms panel\'s LOG tab)', k(B.X, B.A)],
  ['rover.role', 'rover', 'The role panel (vehicles)', k(B.X, B.DOWN)], ['rover.right', 'rover', 'The rover\'s panel (status, the ship\'s hold)', k(B.X, B.RIGHT)],
  ['rover.pipSys', 'rover', 'Power to systems (thrusters\' recharge)', k(B.LEFT)], ['rover.pipEng', 'rover', 'Power to engines (top speed)', k(B.UP)],
  ['rover.pipWep', 'rover', 'Power to weapons (none on the Beetle yet)', k(B.RIGHT)], ['rover.pipReset', 'rover', 'Power balanced', k(B.DOWN)],
  ['rover.assist', 'rover', 'Drive assist on, off', k(B.B, B.LB)], ['rover.thrust', 'rover', 'Vertical thrusters (hold)', k(B.LS), true],
  ['rover.fire', 'rover', 'Primary fire (not in the game yet)', k(B.RB), true], ['rover.fire2', 'rover', 'Secondary fire (not in the game yet)', k(B.LB), true],
  ['rover.turret', 'rover', 'Turret view (not in the game yet)', k(B.X)], ['rover.groupNext', 'rover', 'Next fire group (not in the game yet)', k(B.X, B.RB)],
  ['rover.groupPrev', 'rover', 'Previous fire group (not in the game yet)', k(B.X, B.LB)], ['rover.scoop', 'rover', 'Cargo scoop (not in the game yet)', null],
  ['rover.hudMode', 'rover', 'HUD mode (not in the game yet)', k(B.Y, B.UP)], ['rover.codex', 'rover', 'Codex (not in the game yet)', null],
  ['rover.camera', 'rover', 'Camera suite (not in the game yet)', null], ['rover.freecam', 'rover', 'Free camera (again: back)', k(B.B, B.RIGHT)], ['rover.eject', 'rover', 'Jettison all cargo (not in the game yet)', null],

  // the speeder (src/flight/speeder.js, src/ui/pilot-race.js): the left stick steers, RT drives, LT brakes, A boosts, B drifts (and, held straight, brakes), Y the camera
  ['speeder.boost', 'speeder', 'Boost (hold: the meter drains, and recharges when you let go)', k(B.A), true], ['speeder.drift', 'speeder', 'Drift (hold: slide round a bend; held straight, an air brake)', k(B.B), true],
  ['speeder.camera', 'speeder', 'Camera: behind, cockpit, close, hood', k(B.Y)], ['speeder.map', 'speeder', 'Race map: 2D, 3D, auto', k(B.UP)], ['speeder.respawn', 'speeder', 'Back to the last gate', k(B.X)],
  ['speeder.pause', 'speeder', 'Pause: leave or carry on', k(B.START)], ['speeder.leave', 'speeder', 'Leave the race', k(B.BACK)],
  ['speeder.lookBack', 'speeder', 'Look behind (hold: the camera swings round; the right stick looks about)', k(B.RS), true],
  // (the submersible racer under the water, src/flight/subdive.js: the bumpers step the ballast heavier and lighter, LB held blows the tanks; D-up steps to the next mark)
  ['speeder.ballastUp', 'speeder', 'Ballast heavier: surface, neutral, dive (the submersible)', k(B.RB)], ['speeder.ballastDown', 'speeder', 'Ballast lighter (hold: emergency blow) (the submersible)', k(B.LB), true],
  ['suit.jump', 'suit', 'Jump', k(B.A)], ['suit.run', 'suit', 'Run (on, off)', k(B.LS)], ['suit.aboard', 'suit', 'Back aboard (at the hatch)', k(B.X)],
  ['suit.nav', 'suit', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['suit.sysmap', 'suit', 'System map', k(B.X, B.RB)], ['suit.help', 'suit', 'Help', k(B.X, B.UP)], ['suit.leave', 'suit', 'Back aboard (at the hatch)', k(B.BACK)],
  ['suit.nv', 'suit', 'Night vision on, off', k(B.Y, B.LEFT)], ['suit.freecam', 'suit', 'Free camera (again: back)', k(B.B, B.RIGHT)],
  ['suit.msglog', 'suit', 'The message log (every line the HUD showed: the comms panel\'s LOG tab)', k(B.X, B.A)],

  // the free camera (src/flight/freecam.js): flown as the ship is with the gear down, the left stick travelling, the
  // right looking, the triggers up and down, the bumpers rolling. Entered from a craft's own page (its FREE CAMERA row)
  ['cam.exit', 'cam', 'Leave the camera: back to where you were', k(B.B)], ['cam.view', 'cam', 'View: the next one (leaves the camera)', null],
  ['cam.faster', 'cam', 'Speed up (a step)', k(B.UP)], ['cam.slower', 'cam', 'Slow down (a step)', k(B.DOWN)], ['cam.fast', 'cam', 'Fast: four times the speed (hold)', k(B.A), true],
  ['cam.hud', 'cam', 'HUD on, off', k(B.X)], ['cam.level', 'cam', 'Level the horizon (roll it flat)', k(B.Y)],
  ['cam.rollL', 'cam', 'Roll left (hold)', k(B.LB), true], ['cam.rollR', 'cam', 'Roll right (hold)', k(B.RB), true], ['cam.pause', 'cam', 'Pause', k(B.START)],
  ['cam.zoomIn', 'cam', 'Zoom in: a narrower field of view (hold)', k(B.RIGHT), true], ['cam.zoomOut', 'cam', 'Zoom out: a wider field of view (hold)', k(B.LEFT), true],
  ['cam.lock', 'cam', 'Lock the turning: the camera keeps its heading while it travels (on, off)', k(B.RS)], ['cam.attach', 'cam', 'Fixed to the ship (it moves with her) or to the world (it stays put)', k(B.BACK)],

  ['map.choose', 'map', 'Pick the star the sight is on (again, held: plot or clear its route)', k(B.A)], ['map.back', 'map', 'Close the map', k(B.B)], ['map.jump', 'map', 'Jump to the set star', k(B.BACK)],
  ['map.vertical', 'map', 'Move stick: up and down moves vertically', k(B.X)], ['map.recenter', 'map', 'Back to where you are', k(B.Y)],
  ['map.filters', 'map', 'Side panel, next: none, route settings, filters', k(B.RB)], ['map.route', 'map', 'Side panel, back: filters, route settings, none', k(B.LB)],
  ['map.sysmap', 'map', 'The picked star\'s system map', k(B.Y, B.RIGHT)], ['map.view', 'map', 'The map\'s view: standard, realistic (the system map\'s 3D view: the habitable zone on or off)', k(B.Y, B.RB)],
  ['map.bookmark', 'map', 'Bookmark the picked star (again: off)', k(B.RS)], ['map.bookmarks', 'map', 'The bookmarks', k(B.Y, B.LEFT)],
  ['map.clearRoute', 'map', 'Clear the route (and its jump)', k(B.Y, B.DOWN)], ['map.search', 'map', 'Search for a system by name', k(B.Y, B.UP)],
  // the full-spectrum scanner (Elite's FSS): resolve, close, target what's resolved, its help; zoom and tune on the triggers and the stick
  ['fss.resolve', 'fss', 'Discovery scan, then resolve the signal tuned', k(B.A)], ['fss.close', 'fss', 'Close the scanner', k(B.B)],
  ['fss.target', 'fss', 'Target the signal tuned (once resolved)', k(B.X)], ['fss.help', 'fss', 'The scanner\'s help', k(B.Y)],

  ['menu.up', 'menu', 'Up', k(B.UP)], ['menu.down', 'menu', 'Down', k(B.DOWN)], ['menu.left', 'menu', 'Left', k(B.LEFT)], ['menu.right', 'menu', 'Right', k(B.RIGHT)],
  ['menu.choose', 'menu', 'Choose', k(B.A)], ['menu.back', 'menu', 'Back', k(B.B)], ['menu.tabNext', 'menu', 'Next tab', k(B.RB)], ['menu.tabPrev', 'menu', 'Previous tab', k(B.LB)],
  ['menu.bookmark', 'menu', 'Bookmark (the system map, navigation); sell (the market)', k(B.X)],
  ['menu.waypoint', 'menu', 'Waypoint on a world\'s map: hold to mark the reticle\'s spot (or clear the mark there); tap for the marks and typed coordinates', k(B.RS)],
].map(([id, place, label, def, hold = false]) => ({ id, place, label, def, hold }));

/** The sticks and triggers. `y`: a look or pitch, which invert Y flips; `inv`: inverted by default. */
export const AXES = [
  ['walk.moveX', 'walk', 'Walk: sideways', 'LX'], ['walk.moveY', 'walk', 'Walk: forward, back', 'LY'], ['walk.lookX', 'walk', 'Look: left, right', 'RX'], ['walk.lookY', 'walk', 'Look: up, down', 'RY', true],
  ['ship.pitch', 'ship', 'Pitch', 'RY', true], ['ship.yaw', 'ship', 'Yaw', 'RX'], ['ship.roll', 'ship', 'Roll', 'LX'], ['ship.ahead', 'ship', 'Throttle: forward, back', 'LY'],
  ['ship.altLat', 'ship', 'Left stick switched: thrust sideways', 'LX'], ['ship.altVert', 'ship', 'Left stick switched: thrust up, down', 'LY', false, true],
  ['ship.lat', 'ship', 'Thrust sideways', 'NONE'], ['ship.vert', 'ship', 'Thrust up, down', 'NONE'],
  ['rover.steer', 'rover', 'Steer', 'LX'], ['rover.drive', 'rover', 'Drive', 'RT'], ['rover.reverse', 'rover', 'Reverse', 'LT'],
  ['rover.pitch', 'rover', 'Pitch (in the air)', 'LY', true], ['rover.roll', 'rover', 'Roll (in the air)', 'LX'], // (Elite's SRV; the steering's stick, since only one of them acts at a time)
  ['speeder.steer', 'speeder', 'Steer', 'LX'], ['speeder.throttle', 'speeder', 'Throttle', 'RT'], ['speeder.brake', 'speeder', 'Air brake', 'LT'],
  ['speeder.lookX', 'speeder', 'Look round the speeder: left, right', 'RX'], ['speeder.lookY', 'speeder', 'Look round the speeder: up, down', 'RY', true],
  ['speeder.pitch', 'speeder', 'Dive planes: nose up, down (the submersible)', 'LY', true],
  ['suit.moveX', 'suit', 'Walk: sideways', 'LX'], ['suit.moveY', 'suit', 'Walk: forward, back', 'LY'], ['suit.lookX', 'suit', 'Look: left, right', 'RX'], ['suit.lookY', 'suit', 'Look: up, down', 'RY', true],
  ['cam.moveX', 'cam', 'Travel: left, right', 'LX'], ['cam.moveY', 'cam', 'Travel: forward, back', 'LY'], ['cam.lookX', 'cam', 'Look: left, right (yaw)', 'RX'], ['cam.lookY', 'cam', 'Look: up, down (pitch)', 'RY', true],
  ['cam.up', 'cam', 'Up (rise)', 'RT'], ['cam.down', 'cam', 'Down (sink)', 'LT'],
  ['map.moveX', 'map', 'Move: sideways', 'LX'], ['map.moveY', 'map', 'Move: forward, back', 'LY'], ['map.orbitX', 'map', 'Turn round the middle', 'RX'], ['map.orbitY', 'map', 'Tilt', 'RY', true],
  ['map.zoomIn', 'map', 'Zoom in', 'RT'], ['map.zoomOut', 'map', 'Zoom out', 'LT'],
  ['fss.tune', 'fss', 'Tune along the band', 'LX'], ['fss.zoomIn', 'fss', 'Zoom the band in', 'RT'], ['fss.zoomOut', 'fss', 'Zoom the band out', 'LT'],
].map(([id, place, label, def, y = false, inv = false]) => ({ id, place, label, def, y, inv }));

/**
 * The keyboard's own functions, that the pad does with its sticks: [id, place, label, keys]. Every function above has
 * keys of its own too (KEY_DEFAULTS), a first and an alternate, rebindable on the Controls screen like the pad's.
 */
export const KEY_ACTIONS = [
  ['walk.kFwd', 'walk', 'Walk forward', ['w', 'ArrowUp']], ['walk.kBack', 'walk', 'Walk back', ['s', 'ArrowDown']], ['walk.kLeft', 'walk', 'Step left', ['a']], ['walk.kRight', 'walk', 'Step right', ['d']],
  ['walk.kTurnLeft', 'walk', 'Turn left', ['ArrowLeft']], ['walk.kTurnRight', 'walk', 'Turn right', ['ArrowRight']], ['walk.kRun', 'walk', 'Run (hold)', ['Shift']],
  // the ship's keyboard, as it was before the Elite binds: the mouse (or the arrows) pitches and yaws, A/D roll, Q/E slide, Space and C thrust up and down
  ['ship.kPitchUp', 'ship', 'Pitch (nose up)', ['ArrowUp']], ['ship.kPitchDown', 'ship', 'Pitch (nose down)', ['ArrowDown']], ['ship.kRollLeft', 'ship', 'Roll left', ['a']], ['ship.kRollRight', 'ship', 'Roll right', ['d']],
  ['ship.kYawLeft', 'ship', 'Yaw left', ['ArrowLeft']], ['ship.kYawRight', 'ship', 'Yaw right', ['ArrowRight']], ['ship.kLeft', 'ship', 'Thrust left', ['q']], ['ship.kRight', 'ship', 'Thrust right', ['e']],
  ['ship.kUp', 'ship', 'Thrust up', [' ']], ['ship.kDown', 'ship', 'Thrust down', ['c']],
  ['rover.kDrive', 'rover', 'Drive', ['w']], ['rover.kReverse', 'rover', 'Reverse', ['s']], ['rover.kLeft', 'rover', 'Steer left', ['a', 'ArrowLeft']], ['rover.kRight', 'rover', 'Steer right', ['d', 'ArrowRight']],
  ['rover.kPitchUp', 'rover', 'Pitch nose up (in the air)', ['ArrowUp']], ['rover.kPitchDown', 'rover', 'Pitch nose down (in the air)', ['ArrowDown']], // (in the air the steering's keys roll it)
  ['speeder.kThrottle', 'speeder', 'Throttle', ['w', 'ArrowUp']], ['speeder.kBrake', 'speeder', 'Air brake', ['s', 'ArrowDown']], ['speeder.kLeft', 'speeder', 'Steer left', ['a', 'ArrowLeft']], ['speeder.kRight', 'speeder', 'Steer right', ['d', 'ArrowRight']],
  ['speeder.kPitchUp', 'speeder', 'Nose up (the submersible)', ['e']], ['speeder.kPitchDown', 'speeder', 'Nose down (the submersible)', ['q']],
  ['suit.kFwd', 'suit', 'Walk forward', ['w']], ['suit.kBack', 'suit', 'Walk back', ['s']], ['suit.kLeft', 'suit', 'Step left', ['a']], ['suit.kRight', 'suit', 'Step right', ['d']],
  ['suit.kTurnLeft', 'suit', 'Turn left', ['ArrowLeft']], ['suit.kTurnRight', 'suit', 'Turn right', ['ArrowRight']], ['suit.kLookUp', 'suit', 'Look up', ['ArrowUp']], ['suit.kLookDown', 'suit', 'Look down', ['ArrowDown']],
  ['suit.kRun', 'suit', 'Run (hold)', ['Shift']],
  ['cam.kFwd', 'cam', 'Travel forward', ['w']], ['cam.kBack', 'cam', 'Travel back', ['s']], ['cam.kLeft', 'cam', 'Travel left', ['a']], ['cam.kRight', 'cam', 'Travel right', ['d']],
  ['cam.kUp', 'cam', 'Rise', ['r', ' ']], ['cam.kDown', 'cam', 'Sink', ['f', 'c']],
  ['cam.kLookUp', 'cam', 'Look up', ['ArrowUp']], ['cam.kLookDown', 'cam', 'Look down', ['ArrowDown']], ['cam.kLookLeft', 'cam', 'Look left', ['ArrowLeft']], ['cam.kLookRight', 'cam', 'Look right', ['ArrowRight']],
].map(([id, place, label, keys]) => ({ id, place, label, keys, keyOnly: true }));
/** The pad's functions' keys: a first and an alternate. */
export const KEY_DEFAULTS = {
  'walk.use': ['e'], 'walk.down': ['q'], 'walk.crouch': ['c'], 'walk.plan': ['p'], 'walk.find': ['g'], 'walk.shutters': ['h'], 'walk.help': ['?', '/'], 'walk.pause': ['Escape'],
  'walk.fire': [' '], 'walk.throw': ['x'], 'walk.reload': ['r'], 'walk.arm': ['1'], 'walk.grenade': ['z'], 'walk.medkit': ['m'],
  'ship.boost': ['Tab'], 'ship.redline': ['r'], 'ship.redlineAbort': ['shift+r'], 'ship.drive': ['j'], 'ship.gravity': ['shift+j'], 'ship.jump': ['k'], 'ship.thrUp': ['w'], 'ship.thrDown': ['s'], 'ship.stop': ['x'],
  'ship.ahead': ['t'], 'ship.next': ['g'], 'ship.prev': ['shift+g'], 'ship.threat': ['h'], 'ship.hostile': ['shift+h'], 'ship.pipSys': ['5'], 'ship.pipEng': ['6'], 'ship.pipWep': ['7'], 'ship.pipReset': ['8'],
  'ship.nav': ['1'], 'ship.sysmap': ['2'], 'ship.galaxy': ['3'], 'ship.right': ['4'], 'ship.dock': ['b'], 'ship.dockpc': ['y'], 'ship.gear': ['l'], 'ship.view': ['v'], 'ship.look': ['u'],
  'ship.orbits': ['o', '='], 'ship.help': ['?', '/'], 'ship.leave': ['Escape', 'Backspace'], 'ship.start': ['Enter'], 'ship.fa': ['z'], 'ship.hatch': ['Home'], 'ship.launch': ['shift+l'], 'ship.rover': ['shift+b'], 'ship.comms': ['m'], 'ship.role': ['shift+c'],
  'ship.lights': ['i', 'Insert'], 'ship.nv': ['shift+i'], 'ship.groupNext': ['n'], 'ship.groupPrev': ['shift+n'], 'ship.fss': ["'"], 'ship.probe': ['shift+m'],
  'ship.subNext': ['.'], 'ship.subPrev': [','], 'ship.heatsink': ['9'], 'ship.chaff': ['0'], 'ship.cell': ['-'], 'ship.ecm': [']'], 'ship.silent': ['Delete'], 'ship.mic': ['\\'],
  'rover.utility': ['m'],
  'rover.galaxy': ['3'], 'rover.right': ['4'], 'rover.comms': ['Enter'], 'rover.role': ['shift+c'], 'rover.pipSys': ['5'], 'rover.pipEng': ['6'], 'rover.pipWep': ['7'], 'rover.pipReset': ['8'],
  'rover.assist': ['z'], 'rover.thrust': ['r'], 'rover.groupNext': ['n'],
  'rover.brake': [' '], 'rover.ahead': ['t'], 'rover.next': ['g'], 'rover.stow': ['b'], 'rover.view': ['v'], 'rover.look': ['u'], 'rover.nav': ['1'], 'rover.sysmap': ['2'], 'rover.help': ['?', '/'], 'rover.leave': ['Escape', 'Backspace'], 'rover.lights': ['i'], 'rover.nv': ['shift+i'],
  'ship.hudStyle': ['F8'], 'ship.freecam': ['F9'], 'rover.freecam': ['F9'], 'suit.freecam': ['F9'],
  'ship.msglog': ['shift+t'], 'rover.msglog': ['shift+t'], 'suit.msglog': ['shift+t'],
  'cam.exit': ['Escape', 'Backspace'], 'cam.view': ['v'], 'cam.faster': ['=', '+'], 'cam.slower': ['-', '_'], 'cam.fast': ['Shift'], 'cam.hud': ['h'], 'cam.level': ['l'], 'cam.rollL': ['q'], 'cam.rollR': ['e'], 'cam.pause': ['p', 'Enter'],
  'cam.zoomIn': ['z'], 'cam.zoomOut': ['x'], 'cam.lock': ['k'], 'cam.attach': ['g'],
  'speeder.boost': ['Shift', 'Tab'], 'speeder.drift': [' ', 'c'], 'speeder.camera': ['v'], 'speeder.map': ['n'], 'speeder.respawn': ['r'], 'speeder.pause': ['p'], 'speeder.leave': ['Escape', 'Backspace'], 'speeder.lookBack': ['b'], 'speeder.ballastUp': ['f'], 'speeder.ballastDown': ['g'],
  'suit.jump': [' '], 'suit.aboard': ['e', 'b'], 'suit.nav': ['1'], 'suit.sysmap': ['2'], 'suit.help': ['?', '/'], 'suit.leave': ['Escape', 'Backspace'], 'suit.nv': ['shift+i'],
};
const KEY_NAME = { ' ': 'SPACE', ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Escape: 'ESC', Backspace: 'BKSP', Delete: 'DEL', PageUp: 'PGUP', PageDown: 'PGDN', Insert: 'INS' };
/** A key as it's written: J, SHIFT+J, SPACE, UP; - for none. */
export const keyLabel = (k) => (!k ? '-' : k.split('+').map((p) => KEY_NAME[p] || p.toUpperCase()).join('+'));

/**
 * How a controller's buttons are named on screen (Options: CONTROLLER). Auto goes by the pad's own make, from the name
 * the browser gives it; the rest as set. PlayStation's face buttons are its cross, circle, square and triangle; a
 * Switch's, and a generic pad's (whose letters vary by maker), are drawn by where they sit, four rings in a diamond
 * with the one meant filled (gfx.js WIDE_GLYPHS). Positions as the standard mapping has them: 0 the bottom face
 * button, 1 the right, 2 the left, 3 the top.
 */
export const BUTTON_STYLES = ['auto', 'xbox', 'playstation', 'switch', 'generic'];
export const BUTTON_STYLE_NAMES = { auto: 'AUTO', xbox: 'XBOX', playstation: 'PLAYSTATION', switch: 'SWITCH', generic: 'GENERIC' };
const DPAD = ['D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT'];
const DIAMOND = ['\uE010', '\uE011', '\uE012', '\uE013'];
export const BUTTON_NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'LS', 'RS', ...DPAD],
  playstation: ['\uE000', '\uE001', '\uE002', '\uE003', 'L1', 'R1', 'L2', 'R2', 'SHARE', 'OPTIONS', 'L3', 'R3', ...DPAD],
  switch: [...DIAMOND, 'L', 'R', 'ZL', 'ZR', '-', '+', 'LS', 'RS', ...DPAD],
  generic: [...DIAMOND, 'L1', 'R1', 'L2', 'R2', 'SELECT', 'START', 'L3', 'R3', ...DPAD],
};
/**
 * The make of a pad, from the name the browser reports for it (its vendor id where it gives one). One it can't tell
 * goes as Xbox: the browser's standard layout is the Xbox pad's, and most other pads are lettered as it is (GENERIC,
 * by where the buttons sit, is there to pick in Options for one that isn't).
 */
export function padMake(id = '') {
  if (/playstation|dualshock|dualsense|sony|054c/i.test(id)) return 'playstation';
  if (/nintendo|switch|pro controller|joy-?con|057e/i.test(id)) return 'switch';
  return 'xbox';
}
/** The style the buttons are named in now: as set, or (auto) the connected pad's make; Xbox with none plugged in. */
// (a pad whose layout isn't the standard one isn't named as an Xbox's or a PlayStation's: its buttons are shown by position)
export const buttonStyle = () => (controls.buttons && controls.buttons !== 'auto' ? controls.buttons : pad.connected && pad.id ? (pad.standard ? padMake(pad.id) : 'generic') : 'xbox');
/** The GAME screen's sample of the buttons as they're named now (or in a style): "A B X Y  LB RB LT RT  BACK START". */
export function buttonSample(style = buttonStyle()) {
  const n = BUTTON_NAMES[style] || BUTTON_NAMES.xbox;
  return `${n.slice(0, 4).join(' ')}  ${n.slice(4, 8).join(' ')}  ${n[8]} ${n[9]}`;
}
const nm = (b) => (BUTTON_NAMES[buttonStyle()] || BUTTON_NAMES.xbox)[b] || `BUTTON ${b}`;
/** A button's name, in the style in use (for text that names one outright). */
export const buttonName = (b) => nm(b);
export const AXIS_NAMES = { LX: 'LEFT STICK X', LY: 'LEFT STICK Y', RX: 'RIGHT STICK X', RY: 'RIGHT STICK Y', LT: 'LT', RT: 'RT', NONE: 'NONE' };
/** A stick's or a trigger's name (the triggers in the style in use: L2, ZL...). */
const axisName = (a) => (a === 'LT' ? nm(B.LT) : a === 'RT' ? nm(B.RT) : AXIS_NAMES[a]);
/** A binding as it's written: A, B+D-DOWN, B+RS+D-LEFT; - for none. */
export const bindLabel = (b) => (!b ? '-' : [...modsOf(b), b.b].map(nm).join('+'));
/** A binding's modifiers (an older single `mod` read as one). */
const modsOf = (b) => (b.mods ? b.mods : b.mod != null ? [b.mod] : []);
const same = (a, b) => !!a && !!b && a.b === b.b && modsOf(a).length === modsOf(b).length && modsOf(a).every((m) => modsOf(b).includes(m));

/**
 * Defaults that have moved: [id]: the bindings it had by default before (X+D-UP and X+D-DOWN went to the comms and role panels).
 * A function still on one of these, in a saved binding, goes to its current default (none, for the ones freed below).
 */
const MOVED = {
  'ship.launch': [k(B.X, B.UP)], 'ship.dock': [k(B.X, B.DOWN)], 'ship.view': [k(B.B, B.RIGHT)], 'rover.view': [k(B.B, B.RIGHT)], // (the views' B+D-RIGHT is the free camera's now)
  // (the owner's Elite binds restored, 2026-12-22: night vision back on B+RS+D-LEFT from the short-lived RS+D-RIGHT; the Beetle's weapon, turret, fire-group and HUD-mode
  // buttons and the wing nav lock keep their Elite chords for when those features exist)
  'rover.nv': [k(B.RS, B.RIGHT)], 'ship.nv': [k(B.RS, B.RIGHT)],
};
/** The controls that were moved on this load but whose new binding is already another function's in their place: they kept the old one (the Controls screen shows the clash). */
export const movedClash = [];
// ───────── the bindings as they stand, kept in the browser ─────────
const byId = Object.fromEntries([...KEY_ACTIONS, ...ACTIONS, ...AXES].map((a) => [a.id, a])); // (ship.ahead: the stick's, the button's place the same)
// the inverts: Y on foot, Y and X flying (the ship's aim), and free look's own X and Y (your head, apart from the ship's aim)
export const controls = { bind: {}, bind2: {}, keys: {}, axes: {}, inv: {}, invertWalk: false, invertFly: false, invertFlyX: false, invertLookX: false, invertLookY: false, invertChaseX: false, invertChaseY: false, raceMap: 'auto', raceDifficulty: 'normal', hints: true, rumble: RUMBLE_DEFAULT, triggerRumble: true, response: 'linear', padTrust: {}, storage: null };
// (invertY, from before the two were split: both at once)
Object.defineProperty(controls, 'invertY', { get() { return controls.invertWalk && controls.invertFly; }, set(v) { controls.invertWalk = controls.invertFly = !!v; }, enumerable: false });
/** Invert Y for a page of functions: on foot (walking, the suit) or flying (the ship, the skiff, the rover, the galaxy map). */
export const invertFor = (place) => (place === 'walk' || place === 'suit' ? controls.invertWalk : place === 'cam' ? controls.invertLookY : place === 'speeder' ? controls.invertChaseY : controls.invertFly);
const copy = (b) => (b ? { mods: [...modsOf(b)], b: b.b } : null);
export function loadControls(storage = globalThis.localStorage) {
  controls.storage = storage;
  let o = null;
  try { o = migrateControls(JSON.parse(storage && storage.getItem(KEY))); } catch { /* the defaults */ } // (bindings under the drives' old action ids move to the new)
  if (o && o.v !== VERSION) o = { invertY: o.invertY, invertWalk: o.invertWalk, invertFly: o.invertFly, invertFlyX: o.invertFlyX, invertLookX: o.invertLookX, invertLookY: o.invertLookY }; // an older layout: keep only the inverts
  controls.bind = {}; controls.bind2 = {}; controls.keys = {}; controls.axes = {}; controls.inv = {};
  for (const a of ACTIONS) controls.bind[a.id] = o && o.bind && a.id in o.bind ? copy(o.bind[a.id]) : copy(a.def);
  // a function still on a default that has since moved goes with it (its old place is another's default now)
  for (const [id, olds] of Object.entries(MOVED)) if (o && o.bind && olds.some((b) => same(o.bind[id], b))) controls.bind[id] = copy(byId[id].def);
  // ...unless the new default is on something else in the place already (the player's own bind, or an alternate): then the old one stays, shown as a clash
  movedClash.length = 0;
  for (const id of Object.keys(MOVED)) {
    const b = controls.bind[id];
    if (!b || !o || !o.bind || !o.bind[id] || same(o.bind[id], b)) continue;
    const mine = ACTIONS.some((x) => x.id !== id && x.place === byId[id].place && (same(controls.bind[x.id], b) || same(o.bind2 && o.bind2[x.id], b)));
    if (mine) { controls.bind[id] = copy(o.bind[id]); movedClash.push(id); }
  }
  for (const a of ACTIONS) controls.bind2[a.id] = o && o.bind2 && o.bind2[a.id] ? copy(o.bind2[a.id]) : null;
  // (saved before the ship's keys were restored, and still the old defaults: the new defaults, not the saved ones)
  const moveShip = !!(o && o.keys && (o.kv ?? 1) < KEYS_REV && shipKeysUncustomized(o.keys));
  for (const a of [...ACTIONS, ...KEY_ACTIONS]) controls.keys[a.id] = o && o.keys && Array.isArray(o.keys[a.id]) && !(moveShip && a.id in SHIP_KEYS_REV1) ? [o.keys[a.id][0] ?? null, o.keys[a.id][1] ?? null] : keyDefault(a.id);
  for (const a of AXES) { controls.axes[a.id] = (o && o.axes && o.axes[a.id]) || a.def; controls.inv[a.id] = o && o.inv && a.id in o.inv ? !!o.inv[a.id] : a.inv; }
  // (one invert Y, from before they were split, sets both)
  controls.invertWalk = !!(o && (o.invertWalk ?? o.invertY));
  controls.invertFly = !!(o && (o.invertFly ?? o.invertY));
  controls.invertFlyX = !!(o && o.invertFlyX); controls.invertLookX = !!(o && o.invertLookX); controls.invertLookY = !!(o && o.invertLookY);
  controls.views = o && o.views && typeof o.views === 'object' ? { ...o.views } : {}; controls.raceView = o && typeof o.raceView === 'string' ? o.raceView : undefined; // (the camera views last chosen: each craft's, and the race's; kept across launches)
  controls.invertChaseX = !!(o && o.invertChaseX); controls.invertChaseY = !!(o && o.invertChaseY); controls.raceMap = o && (o.raceMap === '2d' || o.raceMap === '3d') ? o.raceMap : 'auto'; // (the speeder's minimap: 2D, 3D or AUTO) // (the chase camera's own: free look in the ship, and the speeder's look-around)
  controls.raceDifficulty = o && (o.raceDifficulty === 'easy' || o.raceDifficulty === 'hard') ? o.raceDifficulty : 'normal'; // (the race rivals' skill: EASY, NORMAL, HARD)
  controls.buttons = o && BUTTON_STYLES.includes(o.buttons) ? o.buttons : 'auto';
  controls.hints = !(o && o.hints === false); // (HINTS on the GAME screen: the idle next-action hint; on unless switched off)
  // the controller's rumble: OFF, LOW, MEDIUM (the default) or HIGH, and the triggers' own motors on or off
  controls.rumble = o && Number.isInteger(o.rumble) && o.rumble >= 0 && o.rumble < RUMBLE_LEVELS.length ? o.rumble : RUMBLE_DEFAULT;
  controls.triggerRumble = !(o && o.triggerRumble === false);
  controls.response = o && o.response === 'fine' ? 'fine' : 'linear'; // (STICK RESPONSE)
  controls.padTrust = o && o.padTrust && typeof o.padTrust === 'object' ? Object.fromEntries(Object.entries(o.padTrust).filter(([, v]) => v === true)) : {}; // (pads of another layout the player said to use anyway, by pad id)
  pad.trust = controls.padTrust;
  applyRumble();
  return controls;
}
export function saveControls() {
  try { if (controls.storage) controls.storage.setItem(KEY, JSON.stringify({ v: VERSION, kv: KEYS_REV, bind: controls.bind, bind2: controls.bind2, keys: controls.keys, axes: controls.axes, inv: controls.inv, invertWalk: controls.invertWalk, invertFly: controls.invertFly, invertFlyX: controls.invertFlyX, invertLookX: controls.invertLookX, invertLookY: controls.invertLookY, invertChaseX: controls.invertChaseX, invertChaseY: controls.invertChaseY, raceMap: controls.raceMap, raceDifficulty: controls.raceDifficulty, views: controls.views, raceView: controls.raceView, buttons: controls.buttons, hints: controls.hints, rumble: controls.rumble, triggerRumble: controls.triggerRumble, response: controls.response, padTrust: controls.padTrust })); } catch { /* private window */ }
}
/** STICK RESPONSE one step round (LINEAR, FINE), kept. */
export function stepResponse(d = 1) { const L = Object.keys(RESPONSE); controls.response = L[(L.indexOf(controls.response) + d + L.length) % L.length]; saveControls(); return controls.response; }
/** USE ANYWAY for the pad in use, when its layout isn't the standard one: on, off (by its id), kept. Returns the new setting. */
export function toggleTrust(id = pad.id) { if (!id) return false; if (controls.padTrust[id]) delete controls.padTrust[id]; else controls.padTrust[id] = true; pad.trust = controls.padTrust; saveControls(); return !!controls.padTrust[id]; }
/** What the options' CONTROLLER LAYOUT row says of the pad in use: STANDARD, NOT RECOGNIZED, or NOT RECOGNIZED: USING ANYWAY. Null with no pad. */
export const layoutText = () => (!pad.connected ? null : pad.standard ? 'STANDARD' : controls.padTrust[pad.id] ? 'NOT RECOGNIZED: USING ANYWAY' : 'NOT RECOGNIZED');
/** The rumble settings to the mixer (src/ui/haptics.js). */
export function applyRumble() { haptics.configure({ level: controls.rumble, triggers: controls.triggerRumble }); }
/** CONTROLLER RUMBLE one step (d: 1 or -1, round the four) and kept; TRIGGER RUMBLE on or off and kept. */
export function stepRumble(d = 1) { controls.rumble = (controls.rumble + d + RUMBLE_LEVELS.length) % RUMBLE_LEVELS.length; saveControls(); applyRumble(); return controls.rumble; }
export function toggleTriggerRumble() { controls.triggerRumble = !controls.triggerRumble; saveControls(); applyRumble(); return controls.triggerRumble; }
/** Bind an action (null clears it); whatever else in the same place had that binding takes this one's old binding (a swap). */
export function setBinding(id, b) {
  const a = byId[id], old = controls.bind[id];
  if (b) for (const o of ACTIONS) if (o.id !== id && o.place === a.place && same(controls.bind[o.id], b)) controls.bind[o.id] = old;
  controls.bind[id] = b ? copy(b) : null;
  saveControls();
}
/** The sticks' functions that act only with the Beetle in the air: they share a stick with the ground's (no swapping between the two). */
const inAir = (id) => id === 'rover.pitch' || id === 'rover.roll';
export function setAxis(id, axis) {
  const a = byId[id], old = controls.axes[id];
  if (axis !== 'NONE') for (const o of AXES) if (o.id !== id && o.place === a.place && inAir(o.id) === inAir(id) && controls.axes[o.id] === axis) controls.axes[o.id] = old;
  controls.axes[id] = axis;
  saveControls();
}
/** Clear a function: no button, or no stick. */
export function clearControl(id) { if (byId[id] && byId[id].hold !== undefined) setBinding(id, null); else setAxis(id, 'NONE'); }
export function resetControls(id = null) {
  for (const a of [...ACTIONS, ...AXES]) if (!id || a.id === id) { if (a.hold !== undefined) { controls.bind[a.id] = copy(a.def); controls.bind2[a.id] = null; controls.keys[a.id] = keyDefault(a.id); } else { controls.axes[a.id] = a.def; controls.inv[a.id] = a.inv; } }
  for (const a of KEY_ACTIONS) if (!id || a.id === id) controls.keys[a.id] = keyDefault(a.id);
  saveControls();
}
function keyDefault(id) { const d = (byId[id] && byId[id].keyOnly ? byId[id].keys : KEY_DEFAULTS[id]) || []; return [d[0] ?? null, d[1] ?? null]; }

// ───────── binding without swapping: a binding already in use is kept by both, and shown as a conflict ─────────
/** Set one of a function's four bindings: slot 0 the pad's, 1 its alternate, 2 a key, 3 the alternate key (null clears it). */
export function setSlot(id, slot, v) {
  if (slot === 0) controls.bind[id] = v ? copy(v) : null;
  else if (slot === 1) controls.bind2[id] = v ? copy(v) : null;
  else { const ks = controls.keys[id] || [null, null]; ks[slot - 2] = v || null; controls.keys[id] = ks; }
  saveControls();
}
/** What else in this function's place has the same pad binding (v), or the same key: their ids. */
export function conflicts(id, slot, v) {
  const a = byId[id];
  if (!a || !v) return [];
  const out = [];
  for (const o of [...ACTIONS, ...KEY_ACTIONS]) {
    if (o.place !== a.place || o.id === id) continue;
    if (slot < 2 ? (same(controls.bind[o.id], v) || same(controls.bind2[o.id], v)) : (controls.keys[o.id] || []).includes(v)) out.push(o.id);
  }
  return out;
}
/** A function's binding in a slot, and whether another function in its place shares it. */
export function slotOf(id, slot) { return slot === 0 ? controls.bind[id] : slot === 1 ? controls.bind2[id] : (controls.keys[id] || [])[slot - 2] || null; }
export const inConflict = (id, slot) => conflicts(id, slot, slotOf(id, slot)).length > 0;
/** The keys of a function (a first and an alternate, either null). */
export const keysOf = (id) => controls.keys[id] || [null, null];
/** The functions in a place a key stands for. */
export function keyActions(place, key) {
  if (!key) return [];
  return [...ACTIONS, ...KEY_ACTIONS].filter((a) => a.place === place && (controls.keys[a.id] || []).includes(key)).map((a) => a.id);
}
/** Whether any of a function's keys is down (keys: the set held). */
export const keyHeld = (id, keys) => (controls.keys[id] || []).some((k) => k && keys.has(k));
loadControls();

// ───────── reading them, each frame ─────────
/** A function's pad bindings: its own and its alternate (either may be none). */
const bindsOf = (id) => [controls.bind[id], controls.bind2[id]].filter(Boolean);
/** Every pad binding in a place: [id, binding]. */
const allIn = (place) => { const out = []; for (const a of ACTIONS) if (a.place === place) for (const b of bindsOf(a.id)) out.push([a.id, b]); return out; };
/** The buttons that are a combo's modifier in a place. */
const modsIn = (place) => { const M = new Set(); for (const [, b] of allIn(place)) for (const m of modsOf(b)) M.add(m); return M; };
const allDown = (ms) => ms.every((m) => pad.down(m));
/** When a combo last fired with each button as its last press (LS+A: A), so that press isn't A's own too. */
const firedMain = new Map();
/** Whether another binding here on the same button, with more held, matches too (B+LB, not LB). */
const outdone = (place, id, b, ms) => allIn(place).some(([oid, ob]) => oid !== id && ob.b === b.b && modsOf(ob).length > ms.length && ms.every((m) => modsOf(ob).includes(m)) && allDown(modsOf(ob)));
function tapOne(a, id, b) {
  const ms = modsOf(b);
  if (!ms.length && modsIn(a.place).has(b.b)) {
    // a modifier here: its own press counts on release, if no combo was used, with it held or with it pressed into one,
    // and it wasn't held long enough to bring the wheel up (held that long, letting go does nothing)
    if (!pad.released.has(b.b) || pad.usedAsMod.has(b.b)) return false;
    const f = firedMain.get(b.b), at = pad.pressedAt && pad.pressedAt[b.b];
    if (at != null && FACE.includes(b.b) && performance.now() - at >= WHEEL_S * 1000) return false;
    return !(f != null && at != null && f >= at);
  }
  if (!pad.tap(b.b) || !allDown(ms)) return false;
  const ok = !outdone(a.place, id, b, ms); // not when a more specific combo on the same button matches too
  // (a press used here is used up: letting it go doesn't count as a modifier's own press elsewhere, as B closing a panel
  // then boosting would)
  if (ok) firedMain.set(b.b, performance.now());
  if (ok && ms.length) for (const x of [b.b, ...ms]) claimed.set(x, pad.pressNo ? pad.pressNo[x] : 0);
  return ok;
}
/**
 * A list's step: a menu function pressed this frame, or its button (alone, no modifiers) held long enough to step
 * again (the D-pad held in a menu: once, then after half a second again and again).
 */
export function tapNav(id) {
  if (tap(id)) return true;
  if (!pad.connected || !pad.repeat || !pad.repeat.size) return false;
  return bindsOf(id).some((b) => !modsOf(b).length && pad.repeat.has(b.b));
}
/** Whether a button function was pressed this frame (on its binding or its alternate). */
export function tap(id) {
  const a = byId[id];
  if (!a || !pad.connected) return false;
  return bindsOf(id).some((b) => tapOne(a, id, b));
}
// the buttons of a combo that's fired: held for nothing else until they're let go (LB+RB cuts the throttle, and
// neither then throttles on its own while you let the other go)
const claimed = new Map(); // button: the press it was claimed on
function heldOne(a, id, b) {
  const ms = modsOf(b);
  if (!pad.down(b.b) || !allDown(ms) || (claimed.has(b.b) && claimed.get(b.b) === (pad.pressNo ? pad.pressNo[b.b] : 0))) return false;
  // nor while this button is the modifier of a combo here whose every button is down (LB, with RB: not throttling down)
  if (allIn(a.place).some(([oid, ob]) => oid !== id && modsOf(ob).includes(b.b) && pad.down(ob.b) && allDown(modsOf(ob)))) return false;
  // not while a combo on the same button, with more held, is in use (LB throttles down, but B+LB is flight assist)
  return !outdone(a.place, id, b, ms);
}
/** The active pad changed or connected: what was claimed or fired on the last one means nothing on this. */
export function resetPadState() { claimed.clear(); firedMain.clear(); }
pad.onReset = resetPadState;
/** Whether a button function is held down. */
export function held(id) {
  const a = byId[id];
  if (!a || !pad.connected) return false;
  return bindsOf(id).some((b) => heldOne(a, id, b));
}
/** The sticks' functions that take the square gate (pitch and yaw reach 1 together in a corner); the rover's steering and the rest stay round. */
const GATED = new Set(['ship.pitch', 'ship.yaw']);
/** A stick or trigger function, −1..1 (triggers 0..1), with its own inversion and invert Y. */
export function axis(id) {
  const a = byId[id], src = controls.axes[id];
  if (!a || !pad.connected || !src || src === 'NONE') return 0;
  let v = { LX: pad.lx, LY: pad.ly, RX: pad.rx, RY: pad.ry, LT: pad.lt, RT: pad.rt }[src] || 0;
  if (src.length === 2 && (src[0] === 'L' || src[0] === 'R') && (src[1] === 'X' || src[1] === 'Y')) {
    // a stick: its response curve on its travel, and (ship pitch and yaw) the square gate, with the stick's other axis taken with it
    const [x, y] = src[0] === 'L' ? [pad.lx, pad.ly] : [pad.rx, pad.ry], q = shape(x, y, { curve: RESPONSE[controls.response] || 1, gate: GATED.has(id) });
    v = src[1] === 'X' ? q[0] : q[1];
  }
  return v * (controls.inv[id] ? -1 : 1) * (a.y && invertFor(a.place) ? -1 : 1);
}
/** A function's keys as they're written (the first, or the alternate), or null. */
const keyText = (id) => { const ks = (controls.keys[id] || []).filter(Boolean); return ks.length ? keyLabel(ks[0]) : null; };
const IS_BUTTON = new Set(ACTIONS.map((a) => a.id)), IS_AXIS = new Set(AXES.map((a) => a.id));
/** What a function is on now, for the controller's prompts: its button (or its alternate), else its key; a stick's name. */
export const labelOf = (id) => {
  if (IS_BUTTON.has(id)) { const b = bindsOf(id)[0]; return b ? bindLabel(b) : keyText(id) || '-'; }
  if (IS_AXIS.has(id)) return axisName(controls.axes[id]) || '-';
  return keyText(id) || '-';
};
/**
 * What a prompt names for a function: with a controller connected, its button (its own or the alternate) if it
 * has one; else its key; else `fallback` (what the prompt said before there were bindings).
 */
export function promptOf(id, fallback = '-') {
  if (pad.connected) { const b = bindsOf(id)[0]; if (b) return bindLabel(b); }
  return shiftGlyph(keyText(id) || fallback);
}
/** A prompt's Shift key as the glyph (gfx.js \uE030, 6 px with the key after it): SHIFT+L reads as an arrow and L. Only prompts: the Controls screen keeps the words. */
const shiftGlyph = (s) => String(s).replace(/^SHIFT\+/, '\uE030');

/**
 * A hint line written for the keyboard, with a controller connected: each part ("ENTER BUY IT", "1 CLOSE") that
 * starts with a key the menus use, started with the button instead. Parts are split by two spaces (as sep shows
 * them, with a dot); what isn't a menu key is left as it is.
 */
export function padHint(str) {
  const L = (id, f) => { const b = bindsOf(id)[0]; return b ? bindLabel(b) : f; };
  const back = L('menu.back', 'B'), choose = L('menu.choose', 'A'), mark = L('menu.bookmark', 'X');
  const RULES = [
    [/^(?:\d|M|N|TAB|SHIFT\+[A-Z]|ESC) (CLOSE|BACK|EXIT)\b/, (m, w) => `${back} ${w}`],
    [/^ENTER(?=:|\s|$)/, () => choose], [/^(?:ESC|BKSP)\b/, () => back], [/^DEL(?: \(X\))?(?=\s|$)/, () => mark], [/^SHIFT\+B (MARK|BOOKMARK)\b/, (m, w) => `${mark} ${w}`],
    [/^Q\/E\b/, () => `${L('menu.tabPrev', 'LB')}/${L('menu.tabNext', 'RB')}`], [/^(?:UP\/DOWN|ARROWS|L\/R)\b/, () => 'D-PAD'], [/^LEFT, RIGHT:/, () => 'D-PAD LEFT, RIGHT:'],
  ];
  return str.split(/( {2,}|\n)/).map((part) => { for (const [re, f] of RULES) if (re.test(part)) return part.replace(re, f); return part; }).join('');
}
setHintFn((s) => (pad.connected ? padHint(s) : s));

// ───────── the help overlays, written from the bindings ─────────
/** [the keyboard's functions, what they do, the controller's (if not the same)]; no functions: the mouse's, keyboard only. */
const HELP_ITEMS = {
  walk: [[['walk.kFwd', 'walk.kLeft', 'walk.kBack', 'walk.kRight'], 'WALK', ['walk.moveY']], [['walk.kTurnLeft', 'walk.kTurnRight'], 'TURN', ['walk.lookX']], [null, 'MOUSE LOOK'],
    [['walk.kRun'], 'RUN', ['walk.run']], [['walk.crouch'], 'CROUCH'], [['walk.use'], 'OPEN, CLIMB, USE'], [['walk.down'], 'DOWN'], [['walk.find'], 'FIND TRAVELER'],
    [['walk.shutters'], 'SHUTTERS'], [['walk.plan'], 'DECK PLAN'], [['walk.help'], 'HELP'], [['walk.pause'], 'PAUSE']],
  // walking a site on a job: the same feet, and the weapon
  site: [[['walk.kFwd', 'walk.kLeft', 'walk.kBack', 'walk.kRight'], 'WALK', ['walk.moveY']], [null, 'MOUSE LOOK'], [null, 'CLICK FIRE'], [['walk.fire'], 'FIRE'],
    [['walk.kRun'], 'RUN', ['walk.run']], [['walk.crouch'], 'CROUCH'], [['walk.use'], 'USE (HOLD AT LOCKS)'], [['walk.reload'], 'RELOAD'], [['walk.throw'], 'THROW'],
    [['walk.grenade'], 'GRENADE TYPE'], [['walk.arm'], 'WEAPON'], [['walk.medkit'], 'MEDKIT'], [['walk.plan'], 'PLAN'], [['walk.help'], 'HELP'], [['walk.pause'], 'PAUSE']],
  ship: [[null, 'MOUSE PITCH, YAW'], [['ship.kYawLeft', 'ship.kYawRight'], 'YAW', ['ship.yaw']], [['ship.kPitchUp', 'ship.kPitchDown'], 'PITCH', ['ship.pitch']], [['ship.kRollLeft', 'ship.kRollRight'], 'ROLL', ['ship.roll']],
    [['ship.thrUp', 'ship.thrDown'], 'THROTTLE (SHIFT: SET IT)'], [['ship.kLeft', 'ship.kRight'], 'SIDEWAYS', ['ship.lat']], [['ship.kUp', 'ship.kDown'], 'UP, DOWN', ['ship.vert']], [['ship.boost'], 'BOOST'], [['ship.stop'], 'STOP'],
    [['ship.redline'], 'REDLINE BURN: FAST CLIMB IN A GIANT\'S AIR (FUEL, HEAT)'], [['ship.redlineAbort'], 'REDLINE VENT: DUMP HEAT'],
    [['ship.gear'], 'GEAR'], [['ship.launch'], 'LAUNCH'], [['ship.drive'], 'JUMP OR GRAVITY DRIVE'], [['ship.gravity'], 'GRAVITY DRIVE'], [['ship.jump'], 'JUMP'], [['ship.ahead'], 'TARGET AHEAD'], [['ship.next'], 'NEXT'],
    [['ship.threat'], 'THREAT'], [['ship.dock'], 'REQUEST DOCKING'], [['ship.dockpc'], 'DOCK PC'], [['ship.fire'], 'FIRE'], [['ship.nav'], 'NAV'], [['ship.sysmap'], 'SYSTEM'], [['ship.galaxy'], 'GALAXY'],
    [['ship.right'], 'SHIP'], [['ship.pipSys', 'ship.pipEng', 'ship.pipWep', 'ship.pipReset'], 'POWER'], [['ship.orbits'], 'ORBITS'], [['ship.fa'], 'FLIGHT ASSIST'], [['ship.hatch'], 'CARGO SCOOP'],
    [['ship.look'], 'FREE LOOK'], [['ship.view'], 'VIEW'], [['ship.lights'], 'LIGHTS'], [['ship.nv'], 'NIGHT VISION'], [['ship.groupNext'], 'FIRE GROUP'], [['ship.msglog'], 'MESSAGE LOG'], [['ship.start'], 'SERVICES'], [['ship.leave'], 'LEAVE']],
  skiff: [[null, 'MOUSE PITCH, YAW'], [['ship.kYawLeft', 'ship.kYawRight'], 'YAW', ['ship.yaw']], [['ship.kPitchUp', 'ship.kPitchDown'], 'PITCH', ['ship.pitch']], [['ship.kRollLeft', 'ship.kRollRight'], 'ROLL', ['ship.roll']],
    [['ship.thrUp', 'ship.thrDown'], 'THROTTLE'], [['ship.kLeft', 'ship.kRight'], 'SIDEWAYS'], [['ship.kUp', 'ship.kDown'], 'UP, DOWN'], [['ship.boost'], 'BOOST'], [['ship.stop'], 'STOP'], [['ship.gear'], 'SKIDS'],
    [['ship.dock'], 'DOCK WITH THE SHIP (UNDER ITS BAY)'], [['ship.ahead'], 'TARGET'], [['ship.next'], 'NEXT'], [['ship.nav'], 'NAVIGATION'], [['ship.sysmap'], 'MAP'], [['ship.orbits'], 'ORBITS'], [['ship.view'], 'VIEW'],
    [['ship.leave'], 'LEAVE (AT THE SHIP)']],
  rover: [[['rover.kDrive', 'rover.kReverse'], 'DRIVE, REVERSE', ['rover.drive', 'rover.reverse']], [['rover.kLeft', 'rover.kRight'], 'STEER (IN THE AIR: ROLL)', ['rover.steer']], [['rover.kPitchUp', 'rover.kPitchDown'], 'PITCH IN THE AIR', ['rover.pitch']], [['rover.brake'], 'BRAKE'],
    [['rover.stow'], 'STOW AT THE LIFT, OR RECALL THE SHIP'], [['rover.ahead'], 'TARGET AHEAD'], [['rover.next'], 'NEXT'], [['rover.lights'], 'HEADLIGHTS'], [['rover.nav'], 'NAVIGATION'], [['rover.sysmap'], 'MAP'],
    [['rover.thrust'], 'THRUSTERS'], [['rover.assist'], 'DRIVE ASSIST'], [['rover.pipSys', 'rover.pipEng', 'rover.pipWep', 'rover.pipReset'], 'POWER'], [['rover.galaxy'], 'GALAXY'],
    [['rover.right'], 'ROVER'], [['rover.comms'], 'COMMS'], [['rover.msglog'], 'MESSAGE LOG'], [['rover.view'], 'VIEW'], [['rover.utility'], 'SWAP ROOF KIT AT LIFT'], [['rover.help'], 'HELP'], [['rover.leave'], 'LEAVE THE SEAT (PARKED)']],
  speeder: [[['speeder.kThrottle', 'speeder.kBrake'], 'THROTTLE, AIR BRAKE', ['speeder.throttle', 'speeder.brake']], [['speeder.kLeft', 'speeder.kRight'], 'STEER', ['speeder.steer']], [['speeder.boost'], 'BOOST'], [['speeder.drift'], 'DRIFT'],
    [['speeder.camera'], 'CAMERA'], [['speeder.map'], 'RACE MAP: 2D, 3D, AUTO'], [['speeder.lookBack'], 'LOOK BEHIND (HOLD)', ['speeder.lookX']], [null, 'RIGHT MOUSE BUTTON: HOLD, MOVE TO LOOK'], [['speeder.respawn'], 'BACK TO THE LAST GATE'], [['speeder.pause'], 'PAUSE'], [['speeder.leave'], 'LEAVE THE RACE'],
    [['speeder.kPitchUp', 'speeder.kPitchDown'], 'SUBMERSIBLE: NOSE UP, DOWN', ['speeder.pitch']], [['speeder.ballastUp'], 'SUBMERSIBLE: BALLAST HEAVIER'], [['speeder.ballastDown'], 'SUBMERSIBLE: BALLAST LIGHTER (HOLD: BLOW)']],
  suit: [[['suit.kFwd', 'suit.kLeft', 'suit.kBack', 'suit.kRight'], 'WALK', ['suit.moveY']], [['suit.kRun'], 'RUN', ['suit.run']], [['suit.jump'], 'JUMP'], [null, 'MOUSE LOOK'],
    [['suit.aboard'], 'BACK ABOARD (AT THE HATCH)'], [['suit.nav'], 'NAVIGATION'], [['suit.sysmap'], 'MAP'], [['suit.nv'], 'NIGHT VISION'], [['suit.msglog'], 'MESSAGE LOG'], [['suit.help'], 'HELP']],
  cam: [[['cam.kFwd', 'cam.kLeft', 'cam.kBack', 'cam.kRight'], 'TRAVEL', ['cam.moveY']], [null, 'MOUSE LOOK, WHEEL SPEED'], [['cam.kUp', 'cam.kDown'], 'RISE, SINK', ['cam.up']], [['cam.rollL', 'cam.rollR'], 'ROLL'],
    [['cam.faster', 'cam.slower'], 'SPEED'], [['cam.fast'], 'FAST'], [['cam.zoomIn', 'cam.zoomOut'], 'ZOOM'], [['cam.lock'], 'LOCK TURNING'], [['cam.attach'], 'FIXED TO SHIP, WORLD'], [['cam.level'], 'LEVEL'], [['cam.hud'], 'HUD'], [['cam.exit'], 'LEAVE THE CAMERA']],
};
/**
 * The help overlay for a place (walk, ship, skiff, rover, suit), from the bindings as they are: each function's
 * buttons with a controller connected (its keys where it has none), else its keys; `tail` added at the end.
 * Lines of `width` letters at most.
 */
export function helpFor(kind, tail = [], width = 62, rename = {}) {
  const P = pad.connected, items = [];
  for (const [kids, what, pids] of HELP_ITEMS[kind] || []) {
    if (rename.omit && rename.omit.includes(what)) continue; // (a function the place hasn't now: finding the traveler, in the game)
    if (!kids) { if (!P) items.push(what); continue; }
    const ids = P && pids ? pids : kids;
    // (with a controller, only what's on it: a function with only a key isn't named by its key)
    const padName = (id) => (IS_BUTTON.has(id) ? (bindsOf(id)[0] ? bindLabel(bindsOf(id)[0]) : null) : IS_AXIS.has(id) && controls.axes[id] !== 'NONE' ? axisName(controls.axes[id]) : null);
    const names = [...new Set(ids.map((id) => (P ? padName(id) : keyText(id) || (id === 'ship.fire' ? 'CLICK' : '-'))).filter((v) => v && v !== '-'))];
    if (!names.length) continue;
    // four single keys: WASD, or 5-8 for a run of numbers
    const one = names.length === 4 && names.every((n) => n.length === 1), run = one && names.every((n, i) => /\d/.test(n) && (i === 0 || +n === +names[i - 1] + 1));
    const said = what === 'PAUSE' && (kind === 'walk' || kind === 'site') && rename.pause ? rename.pause : P ? what.replace(/ \(SHIFT: [^)]*\)/, '') : what;
    items.push(`${run ? `${names[0]}-${names[3]}` : names.join(one ? '' : '/')} ${said}`);
  }
  items.push(...tail);
  const lines = [];
  for (const it of items) { const l = lines[lines.length - 1]; if (l != null && l.length + 3 + it.length <= width) lines[lines.length - 1] = `${l} · ${it}`; else lines.push(it); } // (each item set apart by a dot)
  return lines;
}

// ───────── the modifiers' wheel: hold A, B, X or Y and what each button does with it shows ─────────
const FACE = [B.A, B.B, B.X, B.Y];
/** How long a modifier is held before the wheel comes up (s). */
export const WHEEL_S = 0.3;
/** Short names, for the wheel (a function's label cut at its first aside, where it has none here). */
const SHORT_LABEL = {
  'walk.plan': 'DECK PLAN', 'walk.find': 'FIND TRAVELER', 'walk.shutters': 'SHUTTERS', 'walk.help': 'HELP',
  'walk.throw': 'THROW', 'walk.arm': 'NEXT WEAPON', 'walk.grenade': 'NEXT GRENADE', 'walk.medkit': 'MEDKIT',
  'ship.gravity': 'GRAVITY DRIVE', 'ship.next': 'NEXT TARGET', 'ship.prev': 'PREV TARGET', 'ship.threat': 'TOP THREAT', 'ship.hostile': 'NEXT HOSTILE',
  'ship.nav': 'EXTERNAL PANEL', 'ship.galaxy': 'GALAXY MAP', 'ship.sysmap': 'SYSTEM MAP', 'ship.dock': 'REQUEST DOCK', 'ship.dockpc': 'DOCK COMPUTER', 'ship.gear': 'LANDING GEAR',
  'ship.view': 'VIEW', 'ship.orbits': 'ORBIT LINES', 'ship.help': 'HELP', 'ship.right': 'INTERNAL PANEL', 'ship.comms': 'COMMS PANEL', 'ship.msglog': 'MESSAGE LOG', 'rover.msglog': 'MESSAGE LOG', 'suit.msglog': 'MESSAGE LOG', 'ship.role': 'ROLE PANEL', 'ship.fa': 'FLIGHT ASSIST', 'ship.hatch': 'CARGO SCOOP', 'ship.launch': 'LAUNCH',
  'ship.lights': 'LIGHTS', 'ship.nv': 'NIGHT VISION', 'ship.groupNext': 'CYCLE NEXT FIRE GROUP', 'ship.groupPrev': 'CYCLE PREVIOUS FIRE GROUP', 'ship.fss': 'SCANNER (FSS)',
  'ship.redline': 'REDLINE BURN', 'ship.redlineAbort': 'REDLINE VENT', // (apart on the wheel: the labels' own cut read alike)
  'ship.hudStyle': 'HUD STYLE', 'ship.heatsink': 'HEAT SINK', 'ship.chaff': 'CHAFF', 'ship.cell': 'SHIELD CELL', 'ship.ecm': 'ECM', 'ship.silent': 'SILENT RUN', 'ship.stop': 'CUT THROTTLE',
  'rover.next': 'NEXT TARGET', 'rover.stow': 'STOW', 'rover.view': 'VIEW', 'rover.nav': 'NAVIGATION', 'rover.sysmap': 'SYSTEM MAP', 'rover.help': 'HELP', 'rover.lights': 'HEADLIGHTS', 'rover.utility': 'SWAP ROOF KIT', 'rover.nv': 'NIGHT VISION',
  'rover.galaxy': 'GALAXY MAP', 'rover.comms': 'COMMS PANEL', 'rover.role': 'ROLE PANEL', 'rover.right': 'ROVER PANEL', 'rover.assist': 'DRIVE ASSIST', 'rover.thrust': 'THRUSTERS',
  'rover.groupNext': 'NEXT FIRE GROUP', 'rover.groupPrev': 'PREV FIRE GROUP', 'rover.hudMode': 'HUD MODE',
  'suit.nav': 'NAVIGATION', 'suit.sysmap': 'SYSTEM MAP', 'suit.help': 'HELP', 'suit.nv': 'NIGHT VISION',
  'map.sysmap': 'SYSTEM MAP', 'map.bookmarks': 'BOOKMARKS', 'map.clearRoute': 'CLEAR ROUTE', 'map.search': 'SEARCH', 'map.route': 'PANEL BACK', 'map.filters': 'PANEL NEXT',
};
export const shortLabel = (id) => SHORT_LABEL[id] || byId[id].label.split(/[(:;,]/)[0].trim().toUpperCase().slice(0, 14);
const SPOT = { [B.UP]: 'up', [B.DOWN]: 'down', [B.LEFT]: 'left', [B.RIGHT]: 'right', [B.LB]: 'lb', [B.RB]: 'rb', [B.A]: 'a', [B.B]: 'b', [B.X]: 'x', [B.Y]: 'y' };
/** The sticks' buttons: modifiers too, held (LS shows what A, B, X and Y do with it; RS, the D-pad). */
const STICKS = [B.LS, B.RS];
/**
 * The wheel, if one is up: a face button (A, B, X, Y) that's a modifier here, held a moment (`after` s) with
 * no combo pressed yet. What each button does with the modifiers held now: { held: 'B', spots: { up, down, left,
 * right, lb, rb: short names }, more: ['RS: ...'] }, or null.
 */
export function comboHud(place, now = performance.now(), after = WHEEL_S) {
  if (!pad.connected) return null;
  const M = modsIn(place), H = [...pad.held].filter((b) => M.has(b));
  const face = H.filter((b) => FACE.includes(b) || STICKS.includes(b));
  if (!face.length || face.some((b) => !pad.pressedAt || now - (pad.pressedAt[b] || now) < after * 1000)) return null;
  const spots = {}, more = [], ids = {}; // (ids: the function behind each spot, for the HUD styles that sort the menu by what it works on)
  for (const [id, b] of allIn(place)) {
    const ms = modsOf(b);
    if (ms.length !== H.length || !ms.every((m) => H.includes(m))) continue;
    const sp = SPOT[b.b], name = shortLabel(id);
    if (sp && !spots[sp]) { spots[sp] = name; ids[sp] = id; } else more.push(`${nm(b.b)}: ${name}`);
  }
  if (!Object.keys(spots).length && !more.length) return null;
  return { held: H.map(nm).join('+'), mods: H, spots, more, ids };
}
/** The face buttons' own colors, for the wheel's title. */
const FACE_COLORS = {
  xbox: { [B.A]: [96, 196, 96], [B.B]: [220, 84, 72], [B.X]: [86, 140, 228], [B.Y]: [228, 196, 64] },
  playstation: { [B.A]: [110, 150, 230], [B.B]: [220, 84, 72], [B.X]: [214, 120, 186], [B.Y]: [96, 196, 150] },
  plain: { [B.A]: [170, 176, 186], [B.B]: [170, 176, 186], [B.X]: [170, 176, 186], [B.Y]: [170, 176, 186] },
};
const FACE_COLOR = new Proxy({}, { get: (o, b) => (FACE_COLORS[buttonStyle()] || FACE_COLORS.plain)[b], has: (o, b) => b in FACE_COLORS.xbox });
/** Where the wheel goes in a layer `uh` units high: its middle, in the upper half (clear of the HUD's top line). */
export const wheelY = (uh) => Math.max(78, Math.round(uh * 0.32));
/**
 * Draw the wheel, its middle (the D-pad's) at (cx, cy): the D-pad with its arms lit where they do something and
 * each one's function beside it, the bumpers as buttons above to either side with theirs, and the held buttons
 * on top, Elite-style.
 */
export function drawComboHud(ctx, w, cx, cy) {
  const LIT = [150, 240, 190], ON = [118, 196, 166], OFF = [62, 84, 78], D = [8, 14, 16];
  // a function's name by its button: on two lines when it's long (CYCLE PREVIOUS / FIRE GROUP), centered on y; and
  // in no more room than `room` (UI units, to the screen's edge), on as many lines as it takes, a word too long cut
  const lines = (label, room = Infinity) => {
    const fit = Math.max(16, room), words = label.split(' ');
    let ls = [label];
    if (label.length > 14 && words.length > 1) {
      let best = 1;
      for (let i = 1; i < words.length; i++) if (Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length) < Math.abs(words.slice(0, best).join(' ').length - words.slice(best).join(' ').length)) best = i;
      ls = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
    }
    if (ls.some((l) => textWidth(l) > fit)) {
      // narrow: word by word, as many to a line as fit
      ls = [];
      for (const wd of words) { const last = ls[ls.length - 1]; if (last != null && textWidth(`${last} ${wd}`) <= fit) ls[ls.length - 1] = `${last} ${wd}`; else ls.push(wd); }
      ls = ls.map((l) => { let c = l; while (c.length > 1 && textWidth(c) > fit) c = c.slice(0, -1); return c; });
    }
    return ls;
  };
  const tag = (label, x, y, align, room = Infinity) => {
    if (!label) return;
    const ls = lines(label, room), y0 = Math.round(y - (ls.length - 1) * 4);
    ls.forEach((l, i) => {
      const tw = textWidth(l), x0 = Math.round(align === 'r' ? x - tw : align === 'c' ? x - tw / 2 : x);
      rect(ctx, D, x0 - 2, y0 + i * 8 - 2, tw + 4, 9, 0.8);
      text(ctx, l, x0, y0 + i * 8, LIT);
    });
  };
  const s = w.spots, faceMid = !!(s.a || s.b || s.x || s.y);
  if (faceMid) {
    // a stick held, and A, B, X, Y doing something with it: they take the middle, as a diamond, each lit where it does
    // something, its function beside it; the D-pad's functions as single arrows farther out, clear of them
    for (const [k2, dx, dy, b] of [['y', 0, -11, B.Y], ['a', 0, 11, B.A], ['x', -11, 0, B.X], ['b', 11, 0, B.B]]) {
      const col = s[k2] ? (FACE_COLORS[buttonStyle()] ? FACE_COLOR[b] : ON) : OFF;
      rect(ctx, D, cx + dx - 6, cy + dy - 6, 13, 13, 0.6); disc(ctx, col, cx + dx, cy + dy, 5);
      text(ctx, nm(b), cx + dx - Math.floor(textWidth(nm(b)) / 2) + 1, cy + dy - 2, D);
    }
    tag(s.y, cx, cy - 25, 'c', 2 * cx - 8); tag(s.a, cx, cy + 19, 'c', 2 * cx - 8);
    tag(s.x, cx - 19, cy - 2, 'r', cx - 19 - 3); tag(s.b, cx + 19, cy - 2, 'l', cx - 19 - 3);
    const arrow = (x, y, dir, on) => {
      rect(ctx, D, x - 4, y - 4, 9, 9, 0.6); rect(ctx, on ? ON : OFF, x - 3, y - 3, 7, 7);
      const ax = x + (dir === 'left' ? -1 : dir === 'right' ? 1 : 0), ay = y + (dir === 'up' ? -1 : dir === 'down' ? 1 : 0);
      rect(ctx, D, ax, ay, 1, 1); if (dir === 'up' || dir === 'down') rect(ctx, D, ax - 1, ay + (dir === 'up' ? 1 : -1), 3, 1); else rect(ctx, D, ax + (dir === 'left' ? 1 : -1), ay - 1, 1, 3);
    };
    // (the D-pad's, a short list under the diamond: each direction's arrow and what it does)
    let row = 0;
    for (const dir of ['up', 'down', 'left', 'right']) {
      if (!s[dir]) continue;
      const y = cy + 36 + row++ * 11;
      arrow(cx - 30, y, dir, true); tag(s[dir], cx - 22, y - 2, 'l', cx + 22 - 8);
    }
    w.more = [...(w.more || [])].slice(0, Math.max(0, 4 - row)); // (the rest, under the list)
    w.moreY = row * 11;
  } else {
  // the D-pad: a cross, its arms lit where held with these they do something
  rect(ctx, D, cx - 6, cy - 15, 13, 31, 0.82); rect(ctx, D, cx - 15, cy - 6, 31, 13, 0.82);
  rect(ctx, OFF, cx - 3, cy - 3, 7, 7);
  for (const [dir, x, y, ww, hh] of [['up', cx - 3, cy - 13, 7, 10], ['down', cx - 3, cy + 4, 7, 10], ['left', cx - 13, cy - 3, 10, 7], ['right', cx + 4, cy - 3, 10, 7]]) {
    rect(ctx, s[dir] ? ON : OFF, x, y, ww, hh);
    // a dark arrowhead on the lit arms
    if (s[dir]) {
      const ax = cx + (dir === 'left' ? -9 : dir === 'right' ? 9 : 0), ay = cy + (dir === 'up' ? -9 : dir === 'down' ? 9 : 0);
      rect(ctx, D, ax, ay, 1, 1); if (dir === 'up' || dir === 'down') rect(ctx, D, ax - 1, ay + (dir === 'up' ? 1 : -1), 3, 1); else rect(ctx, D, ax + (dir === 'left' ? 1 : -1), ay - 1, 1, 3);
    }
  }
  // (the wheel sits in the middle of the layer, so the room to either edge is about cx)
  tag(s.up, cx, cy - 25, 'c', 2 * cx - 8); tag(s.down, cx, cy + 19, 'c', 2 * cx - 8);
  tag(s.left, cx - 19, cy - 2, 'r', cx - 19 - 3); tag(s.right, cx + 19, cy - 2, 'l', cx - 19 - 3);
  }
  // the bumpers: a pad's shoulder buttons, above the D-pad to either side, with what each does
  const bumper = (x, y, label, on) => {
    const bw = 19, bh = 9;
    rect(ctx, D, x - 1, y - 1, bw + 2, bh + 2, 0.82);
    rect(ctx, on ? ON : OFF, x + 1, y, bw - 2, bh); rect(ctx, on ? ON : OFF, x, y + 1, bw, bh - 2);
    text(ctx, label, x + Math.round((bw - textWidth(label)) / 2), y + 2, D);
  };
  const by = cy - 44;
  bumper(cx - 50, by, nm(B.LB), !!s.lb); bumper(cx + 31, by, nm(B.RB), !!s.rb);
  // the bumpers' functions beside them, out to the screen's edge; with too little room there (a narrow screen), above
  // them instead, each over its own bumper, no wider than half the wheel's width apart
  const sideRoom = cx - 54 - 3;
  let above = 0; // (how high the labels over the bumpers stand, when they're there)
  if (sideRoom >= 40) { tag(s.lb, cx - 54, by + 2, 'r', sideRoom); tag(s.rb, cx + 54, by + 2, 'l', sideRoom); }
  else {
    const room = Math.max(24, cx - 6), nl = s.lb ? lines(s.lb, room).length : 0, nr = s.rb ? lines(s.rb, room).length : 0;
    // each over its own bumper, its foot just above it (the left one's right edge and the right one's left edge apart)
    if (nl) tag(s.lb, cx - 3, by - 4 * nl - 4, 'r', room);
    if (nr) tag(s.rb, cx + 3, by - 4 * nr - 4, 'l', room);
    above = Math.max(nl, nr) * 8;
  }
  // what's held: each face button in its own color, then the others by name
  const faces = (w.mods || []).filter((b) => FACE_COLOR[b]), rest = (w.mods || []).filter((b) => !FACE_COLOR[b]).map(nm);
  const title = `${rest.length ? `+${rest.join('+')} ` : ''}HELD`, tw = faces.length * 11 + textWidth(title);
  let x = Math.round(cx - tw / 2);
  const ty = Math.max(3, cy - 60 - above);
  rect(ctx, D, x - 3, ty - 3, tw + 6, 13, 0.82);
  // (a button drawn by where it sits, the diamond, reads best on its own, light on the dark; a lettered one on its disc)
  for (const b of faces) { if (FACE_COLORS[buttonStyle()]) { disc(ctx, FACE_COLOR[b], x + 4, ty + 3, 4.5); text(ctx, nm(b), x + 4 - Math.floor(textWidth(nm(b)) / 2) + 1, ty + 1, D); } else text(ctx, nm(b), x + 1, ty + 1, LIT); x += 11; }
  text(ctx, title, x + 1, ty + 1, LIT);
  w.more.slice(0, 4).forEach((m, i) => tag(m, cx, cy + 31 + (w.moreY || 0) + i * 9, 'c'));
}

// ───────── the Controls screen ─────────
/**
 * The screen's state: which page and row, which of the four columns (the pad's binding, its alternate, a key, the
 * alternate key), whether it's waiting for a button or a key, and a binding waiting on a yes (it's in use elsewhere).
 */
export function newControlsUi() { return { place: 0, sel: 0, top: 0, col: 0, wait: null, confirm: null }; }
const keyPage = (place) => place !== 'map' && place !== 'menu'; // the menus' and the map's keys are fixed
export function rows(ui) {
  const place = PLACES[ui.place][0];
  return [{ kind: 'invert' }, ...ACTIONS.filter((a) => a.place === place).map((a) => ({ kind: 'button', a })), ...AXES.filter((a) => a.place === place).map((a) => ({ kind: 'axis', a })),
    ...KEY_ACTIONS.filter((a) => a.place === place).map((a) => ({ kind: 'key', a })), { kind: 'reset' }, { kind: 'back' }];
}
/** The columns a row has: a button's four (two on the menus' pages), a stick's one, a keyboard function's two keys. */
const colsOf = (r, place) => (r.kind === 'button' ? (keyPage(place) ? [0, 1, 2, 3] : [0, 1]) : r.kind === 'key' ? [2, 3] : [0]);
const nearestCol = (r, place, c) => colsOf(r, place).reduce((b, x) => (Math.abs(x - c) < Math.abs(b - c) ? x : b));
const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230], CLASH = [255, 110, 90];
const COLX = [128, 176, 224, 270], COLW = 46;
/** The help line in at most two lines, broken between its parts (not inside one: "B CLOSE" stays whole). */
function helpLines(help, w) {
  const parts = sep(help).split(' · '), out = [];
  let cur = '';
  for (const p of parts) { const t = cur ? `${cur} · ${p}` : p; if (cur && textWidth(t) > w) { out.push(cur); cur = p; } else cur = t; }
  if (cur) out.push(cur);
  if (out.some((l) => textWidth(l) > w)) return wrapPx(sep(help), w).slice(0, 2);
  return out.length > 2 ? [out[0], ...wrapPx(out.slice(1).join(' · '), w).slice(0, 1)] : out;
}
export function drawControls(ctx, ui, now) {
  // (the game dimmed behind it, as under the AUDIO and GAME screens, and the screen's own frame)
  backdrop(ctx, [0, 0, 0], 0.55);
  panel(ctx, 0, 0, W_BASE, H, 0.94);
  const place = PLACES[ui.place][0];
  heading(ctx, 'CONTROLS', 8, 6, GREEN);
  const tab = `< ${ui.place + 1}/${PLACES.length}  ${PLACES[ui.place][1]} >`;
  text(ctx, tab, W_BASE - 8 - textWidth(tab), 6, AMBER);
  ['PAD', 'ALT PAD', 'KEY', 'ALT KEY'].forEach((h, c) => { if (c < 2 || keyPage(place)) text(ctx, h, COLX[c], 15, c === ui.col ? WHITE : DIM); });
  const list = rows(ui), vis = 14; // (14 rows: the foot keeps three lines)
  ui.hits = []; // (each row, and each binding's cell, for the mouse)
  if (ui.sel < ui.top) ui.top = ui.sel;
  if (ui.sel >= ui.top + vis) ui.top = ui.sel - vis + 1;
  const col = nearestCol(list[ui.sel], place, ui.col);
  ptrReset();
  const bnd = [1, 1, W_BASE - 2, H - 2];
  list.slice(ui.top, ui.top + vis).forEach((r, k) => {
    const i = ui.top + k, y = 24 + k * 9, on = i === ui.sel, rowBox = [4, y - 2, W_BASE - 8, 9];
    if (on) rect(ctx, [36, 70, 58], 4, y - 2, W_BASE - 8, 9, 0.9);
    ui.hits.push({ kind: 'row', i, x: 4, y: y - 2, w: W_BASE - 8, h: 9, back: r.kind === 'back' });
    if (r.kind !== 'invert' && r.kind !== 'reset' && r.kind !== 'back') for (const c of colsOf(r, place)) ui.hits.push({ kind: 'cell', i, c, x: COLX[c] - 2, y: y - 2, w: r.kind === 'axis' ? W_BASE - 6 - COLX[c] : COLW, h: 9 });
    const label = r.kind === 'invert' ? (place === 'cam' ? 'INVERT Y (LOOK UP AND DOWN, AS FREE LOOK)' : onFoot(ui) ? 'INVERT Y ON FOOT (LOOK UP AND DOWN)' : 'INVERT Y FLYING (PITCH, AND THE MAP)') : r.kind === 'reset' ? 'RESET THIS PAGE TO THE DEFAULTS' : r.kind === 'back' ? 'BACK' : r.a.label.toUpperCase();
    const wide = r.kind === 'invert' || r.kind === 'reset' || r.kind === 'back';
    const shown = cutPx(label, wide ? W_BASE - 16 - 24 : COLX[0] - 12), live = on && !ui.wait && !ui.confirm;
    text(ctx, shown, 8, y, on ? WHITE : r.kind === 'axis' || r.kind === 'key' ? DIM : GREEN);
    if (live) ptrOffer(rowBox, [textBox(shown, 8, y)], bnd);
    if (r.kind === 'invert') { const v = controls[invertKey(ui)] ? 'ON' : 'OFF'; text(ctx, v, W_BASE - 8 - textWidth(v), y, on ? WHITE : AMBER); if (live) ptrOffer(rowBox, [textBox(shown, 8, y), textBox(v, W_BASE - 8 - textWidth(v), y)], bnd); return; }
    if (r.kind === 'reset' || r.kind === 'back') return;
    for (const c of colsOf(r, place)) {
      const waiting = ui.wait && ui.wait.id === r.a.id && ui.wait.slot === c;
      let v;
      if (waiting) v = ui.wait.kind === 'axis' ? 'MOVE...' : c >= 2 ? (ui.wait.shift ? 'SHIFT+...' : 'A KEY...') : 'PRESS...';
      else if (r.kind === 'axis') v = `${axisName(controls.axes[r.a.id])}${controls.inv[r.a.id] ? ' INV' : ''}`;
      else v = c < 2 ? bindLabel(slotOf(r.a.id, c)) : keyLabel(slotOf(r.a.id, c));
      const clash = !waiting && r.kind !== 'axis' && inConflict(r.a.id, c);
      const hot = on && c === col;
      if (hot) rect(ctx, [70, 110, 92], COLX[c] - 2, y - 2, r.kind === 'axis' ? W_BASE - 6 - COLX[c] : COLW, 9, 0.95);
      const vs = cutPx(v, r.kind === 'axis' ? W_BASE - 8 - COLX[c] : COLW - 2);
      if (hot && live) ptrOffer(rowBox, [textBox(shown, 8, y), textBox(vs, COLX[c], y)], bnd);
      text(ctx, vs, COLX[c], y, waiting ? AMBER : clash ? CLASH : hot ? WHITE : v === '-' ? DIM : AMBER);
    }
  });
  // the foot: the whole name of what's picked, and what the buttons and keys do here
  const r = list[ui.sel];
  if (r && r.a) {
    const others = r.kind !== 'axis' ? conflicts(r.a.id, col, slotOf(r.a.id, col)) : [];
    const info = cutPx(others.length ? `ALSO ON THIS: ${others.map((o) => byId[o].label.toUpperCase()).join(', ')}` : r.a.label.toUpperCase(), W_BASE - 16);
    text(ctx, info, Math.round((W_BASE - textWidth(info)) / 2), H - 28, others.length ? CLASH : DIM);
  }
  const help = ui.wait
    ? (ui.wait.kind === 'axis' ? 'MOVE A STICK OR PULL A TRIGGER  (ESC OR WAIT TO CANCEL)' : ui.wait.slot >= 2 ? (ui.wait.shift ? 'NOW A KEY FOR SHIFT+IT, OR SHIFT AGAIN FOR SHIFT ALONE  (ESC CANCELS)' : 'PRESS A KEY (SHIFT, THEN A KEY, FOR SHIFT+IT)  (ESC CANCELS)') : 'PRESS A BUTTON; FOR A COMBO HOLD ONE OR TWO, THEN PRESS')
    : `${nm(B.A)}/ENTER CHANGE  ${nm(B.BACK)}/DEL CLEAR  ${nm(B.Y)} DEFAULT  ${nm(B.X)} INVERT  ${nm(B.LB)} ${nm(B.RB)}/Q E PAGE  ${nm(B.B)} CLOSE`;
  // (the buttons' line, in the frame's width: two lines at most, as long as a controller's names make it)
  helpLines(help, W_BASE - 16).forEach((l, i) => text(ctx, l, Math.round((W_BASE - textWidth(l)) / 2), H - 18 + i * 8, ui.wait ? AMBER : DIM));
  // a binding in use elsewhere: take it anyway (both keep it, shown in red), or not
  if (ui.confirm) {
    const q = ui.confirm, what = q.slot < 2 ? bindLabel(q.v) : keyLabel(q.v);
    const lines = [`${what} IS ALREADY ON:`, ...q.others.slice(0, 3).map((o) => cutPx(byId[o].label.toUpperCase(), W_BASE - 24)), 'BIND IT HERE TOO? THE OTHER KEEPS IT, SHOWN IN RED.', 'A/ENTER YES    B/ESC NO'];
    const bw = Math.min(W_BASE - 8, Math.max(...lines.map(textWidth)) + 16), bh = lines.length * 9 + 10, bx = (W_BASE - bw) / 2, by = (H - bh) / 2;
    rect(ctx, [10, 16, 18], bx, by, bw, bh, 0.98); rect(ctx, CLASH, bx, by, bw, 1); rect(ctx, CLASH, bx, by + bh - 1, bw, 1);
    lines.forEach((l, i) => text(ctx, l, bx + (bw - textWidth(l)) / 2, by + 6 + i * 9, i === 0 ? CLASH : i === lines.length - 1 ? WHITE : AMBER));
  }
  drawPointer(ctx, `${ui.place}:${W_BASE},${H}`, PX, PY, 1, [-PX, -PY, UW, UH]);
  void now;
}
/** Bind a slot, asking first if what's bound is already in use in the place. */
function offer(ui, id, slot, v) {
  const others = conflicts(id, slot, v);
  if (others.length) ui.confirm = { id, slot, v, others };
  else setSlot(id, slot, v);
}
/**
 * One frame of the screen with a controller (its own fixed buttons, so a bad
 * binding can't lock you out of it), or a key (with Shift held, `shift`). Returns 'close' to leave it.
 */
export function controlsInput(ui, now, key = null, shift = false) {
  const list = rows(ui), r = list[ui.sel], place = PLACES[ui.place][0];
  if (ui.confirm) {
    const yes = key === 'Enter' || key === ' ' || (pad.connected && pad.tap(BTN.A)), no = key === 'Escape' || key === 'Backspace' || (pad.connected && pad.tap(BTN.B));
    if (yes) { setSlot(ui.confirm.id, ui.confirm.slot, ui.confirm.v); ui.confirm = null; if (pad.connected) pad.consume(BTN.A); }
    else if (no) { ui.confirm = null; if (pad.connected) pad.consume(BTN.B); }
    return null;
  }
  if (ui.wait) {
    const w = ui.wait;
    if (key === 'Escape' || now - w.at > 8) { ui.wait = null; return null; }
    if (w.slot >= 2) {
      // a key: Shift, then a key, is Shift+it; Shift twice is Shift alone
      if (!key) return null;
      if (key === 'Shift') { if (w.shift) { ui.wait = null; offer(ui, w.id, w.slot, 'Shift'); } else w.shift = true; return null; }
      ui.wait = null;
      offer(ui, w.id, w.slot, (w.shift || shift) && key.length === 1 && /[a-z0-9]/.test(key) ? `shift+${key}` : key);
      return null;
    }
    if (w.kind === 'axis') {
      const v = { LX: pad.lx, LY: pad.ly, RX: pad.rx, RY: pad.ry, LT: pad.lt, RT: pad.rt };
      const best = Object.entries(v).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      if (w.calm && best && Math.abs(best[1]) > 0.6) { setAxis(w.id, best[0]); ui.wait = null; }
      if (!w.calm && Object.values(v).every((x) => Math.abs(x) < 0.3)) w.calm = true;
      return null;
    }
    // a button: wait for everything to be let go, then take what's pressed, and settle it on the first release
    if (!w.calm) { if (pad.held.size === 0) w.calm = true; return null; }
    for (const b of pad.pressed) if (!w.order.includes(b)) w.order.push(b);
    if (w.order.length && pad.released.size) { ui.wait = null; offer(ui, w.id, w.slot, k(...w.order)); } // the buttons held first are the modifiers
    return null;
  }
  const P = pad.connected;
  const nav = key || pad.nav() || (P && pad.tap(BTN.A) ? 'Enter' : P && (pad.tap(BTN.B) || pad.tap(BTN.START)) ? 'Escape' : P && pad.tap(BTN.Y) ? 'y' : P && pad.tap(BTN.X) ? 'x' : P && pad.tap(BTN.BACK) ? 'Delete' : P && pad.tap(BTN.RB) ? 'pageNext' : P && pad.tap(BTN.LB) ? 'pagePrev' : null);
  if (!nav) return null;
  const col = nearestCol(r, place, ui.col);
  if (nav === 'ArrowUp' || nav === 'w') ui.sel = (ui.sel + list.length - 1) % list.length;
  else if (nav === 'ArrowDown' || nav === 's') ui.sel = (ui.sel + 1) % list.length;
  else if (nav === 'ArrowLeft' || nav === 'ArrowRight' || nav === 'a' || nav === 'd') {
    const cs = colsOf(r, place), i = cs.indexOf(col), d = nav === 'ArrowLeft' || nav === 'a' ? -1 : 1;
    ui.col = cs[Math.max(0, Math.min(cs.length - 1, i + d))];
  }
  else if (nav === 'pageNext' || nav === 'pagePrev' || nav === 'e' || nav === 'q' || nav === 'Tab') { ui.place = (ui.place + (nav === 'pagePrev' || nav === 'q' ? PLACES.length - 1 : 1)) % PLACES.length; ui.sel = 0; ui.top = 0; }
  else if (nav === 'Escape') return 'close';
  else if (nav === 'y' && r.a) resetControls(r.a.id);
  else if ((nav === 'Delete' || nav === 'Backspace') && r.a) { if (r.kind === 'axis') setAxis(r.a.id, 'NONE'); else setSlot(r.a.id, col, null); }
  else if (nav === 'x' && r.kind === 'axis') { controls.inv[r.a.id] = !controls.inv[r.a.id]; saveControls(); }
  else if (nav === 'Enter' || nav === ' ') {
    if (r.kind === 'back') return 'close';
    if (r.kind === 'invert') { const key = invertKey(ui); controls[key] = !controls[key]; saveControls(); }
    else if (r.kind === 'reset') { for (const a of [...ACTIONS, ...AXES, ...KEY_ACTIONS]) if (a.place === place) resetControls(a.id); }
    else ui.wait = { id: r.a.id, kind: r.kind === 'axis' ? 'axis' : 'button', slot: col, at: now, calm: false, order: [], shift: false };
  }
  return null;
}
