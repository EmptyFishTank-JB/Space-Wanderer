// The Trailglass Beetle, the survey ship's rover, and what it carries: a roof kit (the lift's survey antenna, or a
// work light) and a rear kit on the deck socket behind the canopy (the bare deck, a cargo pallet, a passenger pod or
// a xeno-biology lab: models.js draws them). Swapped aboard, while the rover is up its lift: at the rover bay's
// console, or from the helm on the role panel. Each kit weighs on the handling; the pallet and the lab gather what a
// world has while the Beetle stands still on it, carried home and unloaded into the hold when it's stowed. Pure.
import { ROVER_UTILITIES } from './rover-cab.js';
import { solid, wetAt } from './world3d.js';
import { iceMarginM } from './lakes.js';

export const BEETLE_NAME = 'Trailglass Beetle';
/**
 * Why the Beetle can't go out where the ship is (scene, the ship), or null: it goes out only with the ship down on dry
 * ground, a world's own or a port standing on it; never docked at a station in space, from an aerostat's pad in a
 * giant's air (or anywhere on a giant), nor over water (an ocean port, a sea, a water world).
 */
export function roverBlockedAt(scene, sh) {
  if (!sh) return 'Land on a world first';
  if (sh.mode === 'docked') return `Docked at a station in space: the ${BEETLE_NAME} goes out only onto a world's ground`;
  if (sh.mode !== 'landed' || !sh.fr || sh.fr.kind !== 'spin') return `Land on a world to deploy the ${BEETLE_NAME}`;
  const body = scene.byId[sh.fr.id];
  if (sh.atSpire || !body || !solid(body)) return `No ground under an aerostat's pad: the ${BEETLE_NAME} goes out only onto solid ground`;
  const l = Math.hypot(sh.p[0], sh.p[1], sh.p[2]) || 1;
  if (body.type === 'water_world' || wetAt(body, [sh.p[0] / l, sh.p[1] / l, sh.p[2] / l])) return `Water under the ship: the ${BEETLE_NAME} goes out only onto dry ground`;
  if (iceMarginM(body, [sh.p[0] / l, sh.p[1] / l, sh.p[2] / l]) < 0) return `Thin ice under the ship: the ${BEETLE_NAME} won't go out onto it`;
  return null;
}
/** The rear kits. speed, accel: shares of the bare Beetle's; gathers: what it takes (geo: minerals anywhere on solid ground, faster where the world has geological signals; bio: samples where it has life); cap: how many (each a tonne in the hold); item: what goes in the hold. */
export const BEETLE_KITS = {
  empty: { name: 'Bare deck', text: 'Nothing on the deck: the Beetle at its lightest and quickest.', speed: 1, accel: 1 },
  cargo: {
    name: 'Cargo pallet', speed: 0.9, accel: 0.82, gathers: 'geo', cap: 2, rate: 1 / 40,
    item: { name: 'Surface minerals', value: 420, kind: 'cargo' },
    text: 'Two bays on a pallet. Stopped on solid ground it gathers surface minerals, quicker on a world with geological signals: up to 2 t, unloaded into the hold when the rover is stowed.',
  },
  passenger: {
    name: 'Passenger pod', speed: 0.95, accel: 0.9, seats: 2,
    text: 'A pressurized pod with two seats: two of your crew ride along (they show on the dashboard), and an engineer among them mends the rover\'s hull as you drive.',
  },
  lab: {
    name: 'Xeno-biology lab', speed: 0.93, accel: 0.86, gathers: 'bio', cap: 4, rate: 1 / 30,
    item: { name: 'Xeno-biological samples', value: 2400, kind: 'cargo' },
    text: 'A mobile lab. Stopped on a world with biological signals it takes samples of what lives there: up to 4, unloaded into the hold when the rover is stowed, to sell at a market.',
  },
};
export const BEETLE_KIT_IDS = Object.keys(BEETLE_KITS);
export const BEETLE_ROOFS = { survey: { name: ROVER_UTILITIES.survey }, worklight: { name: ROVER_UTILITIES.worklight } };
export const BEETLE_ROOF_IDS = Object.keys(BEETLE_ROOFS);
export const kitOf = (id) => (BEETLE_KITS[id] ? id : 'empty');
export const roofOf = (id) => (id === 'worklight' ? 'worklight' : 'survey');
/** The next kit along (dir 1 or -1), for swapping round them. */
export const nextKit = (id, dir = 1) => BEETLE_KIT_IDS[(BEETLE_KIT_IDS.indexOf(kitOf(id)) + dir + BEETLE_KIT_IDS.length) % BEETLE_KIT_IDS.length];
export const nextRoof = (id, dir = 1) => BEETLE_ROOF_IDS[(BEETLE_ROOF_IDS.indexOf(roofOf(id)) + dir + BEETLE_ROOF_IDS.length) % BEETLE_ROOF_IDS.length];

/**
 * What's left on the Beetle's kits between outings (what wouldn't fit in the hold), by kit: { cargo: t, lab: n }. A
 * kit's stays with it while another's fitted, so a pallet's minerals never come home as a lab's samples. (A bare number,
 * as it was kept before, is taken as the fitted kit's.) takeLeft: a kit's, for an outing, and what stays; putLeft: back.
 */
export function leftOf(left, kit) { return typeof left === 'number' ? (left > 0 ? { [kitOf(kit)]: left } : {}) : { ...(left || {}) }; }
export function takeLeft(left, kit) { const L = leftOf(left, kit), k = kitOf(kit), n = L[k] || 0; delete L[k]; return [n, L]; }
export function putLeft(left, kit, n) { const L = leftOf(left, kit), k = kitOf(kit); if (n > 0) L[k] = (L[k] || 0) + n; return L; }

/** The rover's handling with its kit: a copy of its spec, top speed and acceleration scaled by what's on the deck. */
export function beetleSpec(spec, kit) {
  const K = BEETLE_KITS[kitOf(kit)];
  return { ...spec, vmax: spec.vmax * K.speed, accel: spec.accel * K.accel, kit: kitOf(kit) };
}

/**
 * The pallet or the lab at work, a step: while the rover stands still (speed under 0.5 m/s) on a world that has what
 * it gathers, its count rises toward the kit's cap. world: { solid, geo (signals), bio (signals) }. Returns { have
 * (now), rate (per s; 0 when it can't), why (when it can't) }.
 */
export function gatherStep(kit, have, dt, { world, speed = 0 }) {
  const K = BEETLE_KITS[kitOf(kit)];
  if (!K.gathers) return { have, rate: 0, why: null };
  if (have >= K.cap) return { have: K.cap, rate: 0, why: 'full' };
  if (!world) return { have, rate: 0, why: 'no ground' };
  if (K.gathers === 'bio' && !(world.bio > 0)) return { have, rate: 0, why: 'no life here' };
  if (K.gathers === 'geo' && !world.solid) return { have, rate: 0, why: 'no ground' };
  if (speed > 0.0005) return { have, rate: 0, why: 'moving' };
  const rate = K.rate * (K.gathers === 'geo' ? (world.geo > 0 ? 2 : 1) : 1 + 0.25 * (world.bio - 1));
  return { have: Math.min(K.cap, have + rate * dt), rate, why: null };
}

/** What the rover brings home, unloaded into a hold with `room` tonnes free: the whole samples, as cargo items; and what stays aboard the rover. */
export function unload(kit, have, room) {
  const K = BEETLE_KITS[kitOf(kit)];
  if (!K.item) return { items: [], left: 0 };
  const n = Math.min(Math.floor(have + 1e-9), Math.max(0, room));
  return { items: Array.from({ length: n }, () => ({ ...K.item })), left: have - n };
}
