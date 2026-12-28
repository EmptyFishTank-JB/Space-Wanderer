// The pilot's module-level constants (split out of src/ui/pilot.js): the command tables the keys and buttons map through, the keys each screen takes
// for itself, and the few ranges the pilot's subsystems share.
import { RECALL_RANGE_M } from '../../flight/rover-parked.js';

export const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
export const GUN_RANGE = 3; // km, as the lasers reach (combat.js LASER.range)
export const TARGET_KM = 8; // how far the sensors lock a ship or a canister (beyond it, gray on the radar)
export const RECALL_M = RECALL_RANGE_M; // from the rover, the ship farther off than this (m) can be called to you; the parked rover is recalled only from within it
/** Each place's functions (controls.js) and the command each stands for, from a key or a button. */
export const CMDS = {
  suit: [['suit.aboard', 'aboard'], ['suit.leave', 'aboard'], ['suit.nav', 'nav'], ['suit.sysmap', 'sysmap'], ['suit.help', 'help'], ['suit.nv', 'nv'], ['suit.freecam', 'freecam'], ['suit.msglog', 'msglog']],
  rover: [['rover.brake', 'brake'], ['rover.ahead', 'ahead'], ['rover.next', 'next'], ['rover.stow', 'dock'], ['rover.view', 'view'], ['rover.look', 'look'], ['rover.nav', 'nav'], ['rover.sysmap', 'sysmap'], ['rover.help', 'help'], ['rover.leave', 'leave'], ['rover.lights', 'lights'], ['rover.utility', 'roverUtility'], ['rover.nv', 'nv'],
    ['rover.galaxy', 'galaxy'], ['rover.comms', 'comms'], ['rover.msglog', 'msglog'], ['rover.role', 'role'], ['rover.right', 'right'], ['rover.assist', 'assist'],
    ['rover.pipSys', 'pipSys'], ['rover.pipEng', 'pipEng'], ['rover.pipWep', 'pipWep'], ['rover.pipReset', 'pipReset'],
    ['rover.fire', 'notYet'], ['rover.fire2', 'notYet'], ['rover.turret', 'notYet'], ['rover.groupNext', 'notYet'], ['rover.groupPrev', 'notYet'], ['rover.scoop', 'notYet'],
    ['rover.hudMode', 'notYet'], ['rover.codex', 'notYet'], ['rover.camera', 'notYet'], ['rover.eject', 'notYet'], ['rover.freecam', 'freecam']],
  ship: [['ship.boost', 'boost'], ['ship.redline', 'redline'], ['ship.redlineAbort', 'redlineAbort'], ['ship.drive', 'sc'], ['ship.gravity', 'sconly'], ['ship.jump', 'jump'], ['ship.stop', 'stop'], ['ship.ahead', 'ahead'], ['ship.next', 'next'], ['ship.prev', 'prev'],
    ['ship.threat', 'threat'], ['ship.hostile', 'hostile'], ['ship.pipSys', 'pipSys'], ['ship.pipEng', 'pipEng'], ['ship.pipWep', 'pipWep'], ['ship.pipReset', 'pipReset'],
    ['ship.nav', 'nav'], ['ship.galaxy', 'galaxy'], ['ship.sysmap', 'sysmap'], ['ship.dock', 'dock'], ['ship.dockpc', 'dockpc'], ['ship.gear', 'gear'], ['ship.view', 'view'],
    ['ship.look', 'look'], ['ship.freecam', 'freecam'], ['ship.alt', 'alt'], ['ship.orbits', 'orbits'], ['ship.help', 'help'], ['ship.leave', 'leave'], ['ship.start', 'start'],
    ['ship.right', 'right'], ['ship.comms', 'comms'], ['ship.role', 'role'], ['ship.fa', 'fa'], ['ship.hatch', 'hatch'], ['ship.launch', 'launch'], ['ship.rover', 'roverOut'], ['ship.lights', 'lights'], ['ship.nv', 'nv'], ['ship.groupNext', 'groupNext'], ['ship.groupPrev', 'groupPrev'], ['ship.fss', 'fss'], ['ship.probe', 'probe'],
    ['ship.hudStyle', 'hudStyle'], ['ship.heatsink', 'heatsink'], ['ship.chaff', 'chaff'], ['ship.cell', 'cell'], ['ship.ecm', 'ecm'], ['ship.silent', 'silent'],
    ['ship.hardpoints', 'hardpoints'], ['ship.hostilePrev', 'hostilePrev'], ['ship.routeNext', 'routeNext'], ['ship.rotcorr', 'rotcorr'], ['ship.radarUp', 'radarUp'], ['ship.radarDown', 'radarDown'], ['ship.quickComms', 'comms'], ['ship.msglog', 'msglog'],
    // not in the game yet: each says so
    ['ship.subNext', 'subNext'], ['ship.subPrev', 'subPrev'],
    ...['wing1', 'wing2', 'wing3', 'targetsTarget', 'wingNav', 'hudMode', 'codex', 'mic', 'hmd', 'orderDock', 'orderDefend', 'orderAttack', 'orderFocus', 'orderHoldFire', 'orderHold', 'orderFollow', 'orders', 'crewMode', 'crewFire', 'crewFire2'].map((n) => [`ship.${n}`, `todo:ship.${n}`])],
};
export const CMD_OF = Object.fromEntries(Object.values(CMDS).flat());
/** The keys no binding moves: pause, the scanner's range, and F1 for the help. */
export const FIXED_KEYS = { p: 'pause', PageUp: 'radarUp', PageDown: 'radarDown', F1: 'help' };
/** Which page of the bindings a craft is on. */
export const placeOf = (c) => (c.kind === 'suit' ? 'suit' : c.kind === 'rover' ? 'rover' : 'ship');
/** A key as the bindings write it: with Shift, `shift+j`, or the key itself where nothing is bound with Shift (`?`). */
export const keyNames = (k, shift) => (shift && k !== 'Shift' ? [`shift+${k}`, k] : [k]);
export const PANEL_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'Delete', 'Backspace'];
export const MAP_KEYS = ['w', 'a', 's', 'd', 'c', ' ', 'q', 'e', 'r', 'f', 't', 'g', 'Tab', 'b']; // the galaxy map's, while it's open
export const FSS_KEYS = ['a', 'd', ' ', 'q', 'e']; // the scanner's, while it's open (tuning, scanning)
/** The docked menu's keys, while it's up (src/flight/dockmenu.js): the arrows and WASD step through it, Enter, Space or E chooses. */
export const DOCK_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', Enter: 'choose', ' ': 'choose', e: 'choose' };
/**
 * A docking request's answer as the HUD gets it: the reply r (craft.js requestDocking) on the comms from `who`, and as the pilot's own toast only when the comms line would not
 * already say it word for word (an aerostat's or a settlement's "Name: cleared for pad n" was shown twice, the toast's and the comms', the same line). { toast, comm }.
 */
export function dockReply(r, who) {
  const comm = String(r).replace(/^[^:]+: /, '');
  return { toast: `${who}: ${comm}` === r ? null : r, comm };
}
/**
 * What leaving the survey ship's helm says: in flight it holds its course; down (docked, or landed on a pad or the ground) it doesn't fly anywhere (found in the Mavis 1102
 * play test: docked at an aerostat with the tube sealed, "The ship holds its course").
 */
export const leaveHelmLine = (c) => (c.mode === 'docked' || c.mode === 'landed' ? `You leave the helm. The ship sits ${c.mode === 'docked' || c.atSpire || c.atBase ? 'on its pad' : 'on its gear'}, its engines idle` : 'You leave the helm. The ship holds its course');
export const FAUNA_KM = 3; // (fauna in the nav list and to target: within 3 km, the most the air shows them at)
/**
 * An aerostat's traffic control to a ship of its own, coming in to a pad or lifting off it: a spire's pads stand out on arms, a carrier's lie down its flight deck
 * (found in the Mavis 1102 play test: the Huygens Carrier told its ships to "come in along its arm"; it has none). kind: 'spire' or 'carrier' (aerostat.js AEROSTATS).
 */
export const padTrafficLine = (kind, phase, who, pad) => (phase === 'approach' ? `${who}, cleared to land, pad ${pad}. ${kind === 'carrier' ? 'Come in over the stern, down the deck.' : 'Come in along its arm.'}` : `${who}, cleared to lift. ${kind === 'carrier' ? 'Climb out off the bow.' : 'Climb out along the arm.'}`);
