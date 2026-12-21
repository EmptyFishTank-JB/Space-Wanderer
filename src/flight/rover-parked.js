// The Beetle left behind (docs/DECISIONS.md, "The Beetle can be left behind"): the rover can stay parked on a world while you
// board the ship and take off; it stays exactly where it was left for as long as you stay in the system, shown on the maps as a
// waypoint ("Beetle (parked)"). Jumping out of the system with it still parked loses it, after a warning; the ship's rover bay
// is then empty (the flag is on the ship's record in the career, so it is saved with it) until a new one is bought at a station
// or a settlement. Pure: no DOM. The pilot (src/ui/pilot.js, pilot-rover.js) calls these with its session and the career.
import { BEETLE_NAME } from './beetle.js';
import { activeShip } from './shiptypes.js';
import { spend } from './career.js';
import { v3 } from './world3d.js';
import { latLonOfDir } from './geo.js';
import { newMarks, placeMark, removeMark, marksOn, greatCircle } from './waypoint.js';

/** What a replacement Beetle costs (cr): about two thirds of a Linnet (9,000, the cheapest ship in the yard), a good deal under a module like the prismatic shield (22,000). */
export const BEETLE_PRICE = 6500;
/** A replacement comes bare: no rear kit (the bare deck), the survey antenna on its roof. Kits are swapped at the bay, as ever. */
export const REPLACEMENT_FIT = { roverKit: 'empty', roverUtility: 'survey' };
/** Why there's nothing to deploy. */
export const NO_ROVER_WHY = 'No rover aboard: buy one at a station or settlement';
/** The waypoint the parked rover is marked by. */
export const PARKED_MARK = 'Beetle (parked)';
/** After this long parked and unattended (s) its lights go off. */
export const LIGHTS_OFF_S = 45;
/** The ship called within this of the rover (m): "Recall the rover" works (the same range the ship comes to you from). */
export const RECALL_RANGE_M = 300;

/** The ship's record in the career (the one flown); an older career's has no flag: the rover is aboard. */
const rec = (profile) => activeShip(profile);
/** Whether the rover bay is empty (the rover lost, not bought again). */
export const bayEmpty = (profile) => !!(rec(profile) && rec(profile).roverLost);
/** Why the rover can't be deployed for want of one, or null. (Parked out on a world is not "empty": it's out.) */
export const deployWhy = (profile) => (bayEmpty(profile) ? NO_ROVER_WHY : null);

/** The world the rover is parked on, or null. */
export function parkedBody(session) {
  const r = session && session.rover;
  return r && r.fr && r.fr.kind === 'spin' ? session.scene.byId[r.fr.id] || null : null;
}
/** "The Beetle is parked on Luna. It will be left behind. Jump anyway?" when leaving with it out, else null. */
export const jumpWarning = (session) => {
  if (!session || !session.rover) return null;
  const b = parkedBody(session);
  return `The Beetle is parked on ${b ? b.name : 'a world'}. It will be left behind. Jump anyway?`;
};

/**
 * Lose the rover for good (the jump out of the system went through): the craft gone, its mark with it, what it carried and the
 * kit it had gone, the bay empty. Returns what was lost (its world's name) or null if there was none out.
 */
export function loseRover(session, profile) {
  const r = session && session.rover, b = parkedBody(session);
  if (r) { session.rover = null; dropMark(session); }
  if (rec(profile)) rec(profile).roverLost = true;
  if (session && session.ship) session.ship.beetleLeft = {};
  return r ? (b ? b.name : 'a world') : null;
}

/** What a replacement needs at a port: why it can't be had (the bay isn't empty, no credits), or null. */
export function offerWhy(profile) {
  if (!bayEmpty(profile)) return 'The rover bay is not empty: nothing to replace';
  if (profile.credits < BEETLE_PRICE) return `Not enough credits: ${BEETLE_PRICE.toLocaleString('en-US')} cr`;
  return null;
}
/** Buy a replacement: paid, the bay refilled with a bare Beetle (REPLACEMENT_FIT). { ok, msg }. The caller saves. */
export function buyBeetle(profile, ship = null) {
  if (!bayEmpty(profile)) return { ok: false, msg: 'The rover bay is not empty: nothing to replace' };
  if (!spend(profile, BEETLE_PRICE)) return { ok: false, msg: `Not enough credits: ${BEETLE_PRICE.toLocaleString('en-US')} cr` };
  rec(profile).roverLost = false;
  if (ship) { ship.roverKit = REPLACEMENT_FIT.roverKit; ship.roverUtility = REPLACEMENT_FIT.roverUtility; ship.beetleLeft = {}; }
  return { ok: true, msg: `Bought: a new ${BEETLE_NAME}, bare deck, for ${BEETLE_PRICE.toLocaleString('en-US')} cr. It is in the rover bay` };
}

/**
 * Why the parked rover can't be recalled (it drives itself home and up its lift), or null: only with the ship landed on its world
 * within RECALL_RANGE_M of it, and nobody in it. `W` is the pilot's world-frame of a craft (p in km).
 */
export function recallWhy(session, W, range = RECALL_RANGE_M) {
  const r = session && session.rover, sh = session && session.ship;
  if (!r) return 'No rover is out';
  const b = parkedBody(session), where = b ? b.name : 'a world';
  if (session.suit && session.suit.inRover) return 'Someone is in the cabin: leave the rover first';
  if (!sh || sh.mode !== 'landed' || !sh.fr || sh.fr.kind !== 'spin' || sh.fr.id !== r.fr.id) return `The Beetle is parked on ${where}: land the ship within ${range} m of it to recall it`;
  const d = v3.len(v3.sub(W(r).p, W(sh).p)) * 1000;
  return d > range ? `The Beetle is ${Math.round(d)} m from the ship: land the ship within ${range} m of it to recall it` : null;
}

// ───────── the waypoint ─────────
const parkedMark = (session) => (session && session.marks ? marksOn(session.marks, session.systemId).find((m) => m.name === PARKED_MARK) || null : null);
function dropMark(session) {
  const m = parkedMark(session);
  if (!m) return;
  removeMark(session.marks, m.id);
  if (session.target === m.id) session.target = null;
}
/** Where the rover is on its world: { lat, lon } (degrees). */
export const roverLatLon = (session) => { const b = parkedBody(session); return b ? latLonOfDir(b, v3.norm(session.rover.p)) : null; };
/**
 * The mark that says where the Beetle is parked, kept up to date: there while it's out and nobody drives it, gone while you drive
 * it (and once it's stowed or lost). Returns the mark or null (none: full list, not parked).
 */
export function syncParkedMark(session, driven) {
  const r = session && session.rover, b = parkedBody(session);
  if (!r || !b || driven) { dropMark(session); return null; }
  const at = roverLatLon(session), m = parkedMark(session);
  if (m) {
    if (m.body !== b.id || greatCircle(b.R, m, at).d > 0.02) { m.body = b.id; m.lat = Math.round(at.lat * 1e5) / 1e5; m.lon = Math.round(at.lon * 1e5) / 1e5; }
    return m;
  }
  if (!session.marks) session.marks = newMarks();
  const p = placeMark(session.marks, { sys: session.systemId, body: b.id, lat: at.lat, lon: at.lon, name: PARKED_MARK, R: b.R }, 0);
  return p.ok ? p.mark : null;
}

/**
 * Each frame: a rover nobody's driving is held parked (brake on); its lights go off after LIGHTS_OFF_S unattended; its mark is kept.
 * `driven`: you're at its wheel, or walking about in its cabin.
 */
export function parkedStep(session, dt, driven) {
  const r = session && session.rover;
  if (!r) return;
  if (driven) { r.parkT = 0; return; }
  r.handbrake = true;
  r.parkT = (r.parkT || 0) + dt;
  if (r.parkT > LIGHTS_OFF_S && r.lights !== false) r.lights = false;
}
