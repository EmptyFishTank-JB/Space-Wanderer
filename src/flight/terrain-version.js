// A world's terrain version (docs/terrain/contract.md): which ground, and which rocks and plants, stand on it. It is a property of the body in the scene (body.terrainVersion).
//   1: today's: rocks and plants on a latitude and longitude grid (the default path, frozen).
//   2: rocks, stones and plants on the cube-face lattice (scatter.js), and a map world's coast the card's contour. Runs only with ?terrain=unified (or ?terrainv=2).
//   3: version 2's, and the landforms (terrain3.js: ridged ranges, fault scarps; the felt ground is the finest drawn triangles). Runs only with ?terrain=unified&terrainv=3.
//   4: version 3's, and the planet generator on generated plate worlds (planet-gen.js: crust age, hotspot tracks, climate and biomes driving the deserts, snow line, rivers and colors). An authored
//      world (or one whose record says landforms.planet: false) has version 3's ground on it. Runs only with ?terrain=unified&terrainv=4.
// A world where a craft of yours stands keeps the version it had (a "pin", written in the save) until every one of them has left it; nothing changes near you. Pure but for the page's address.

export const TERRAIN_V1 = 1, TERRAIN_V2 = 2, TERRAIN_V3 = 3, TERRAIN_V4 = 4;
/** The versions a save may pin a world to, over 1. */
const PINNABLE = [TERRAIN_V2, TERRAIN_V3, TERRAIN_V4];
/** A pin is let go only once the eye is this many of the world's radii from its middle (world-prep.js fadeLowR). */
export const RELEASE_R = 3;
/** Your craft (savegame.js MINE). */
const MINE = ['ship', 'skiff', 'rover', 'suit'];

let forced = null;
/** The version a new scene's worlds are built at: ?terrainv=1|2|3|4 (3 and 4 only with ?terrain=unified), else 2 with ?terrain=unified, else 1. */
// (the page's address read at most every ADDR_MS: reading location.search builds a string each time, and a generated world's texture asks for this on every lookup, celestial.js; the address changes
// only at start-up and when a setting rewrites it, and the version is read when a scene is made)
let addr = null, addrAt = -1e9, addrV = TERRAIN_V1;
const ADDR_MS = 200;
export function defaultVersion(search) {
  if (forced != null) return forced;
  if (search !== undefined) return versionOfAddress(search || '');
  const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (addr === null || t - addrAt > ADDR_MS) { const s = (typeof location !== 'undefined' && location.search) || ''; if (s !== addr) { addr = s; addrV = versionOfAddress(s); } addrAt = t; }
  return addrV;
}
function versionOfAddress(search) {
  const q = /[?&]terrainv=([1234])\b/.exec(search || ''), unified = /[?&]terrain=unified\b/.test(search || '');
  if (q && (+q[1] < 3 || unified)) return +q[1]; // (versions 3 and 4 need the unified surface to draw them)
  return unified ? TERRAIN_V2 : TERRAIN_V1;
}
/** For tests and tools: hold the default at v (null: back to the address's). */
export const setDefaultVersion = (v) => { forced = v; };
export const versionOf = (body) => (body && body.terrainVersion) || TERRAIN_V1;

/** The ids of the worlds (with a solid relief) a craft of yours stands on: the ship or the skiff landed, the Beetle out, you in your suit on the ground. */
export function pinnedBodies(session) {
  const out = new Set(), sc = session && session.scene;
  if (!sc) return out;
  for (const k of MINE) {
    const c = session[k];
    if (!c || !c.fr || c.fr.kind !== 'spin') continue;
    // (a ship or skiff in flight over a world, in its turning frame, does not stand on it; the rover and you in your suit, out at all, do)
    if ((k === 'ship' || k === 'skiff') && c.mode !== 'landed') continue;
    const b = sc.byId[c.fr.id];
    if (b && b.relief > 0 && b.type !== 'water_world') out.add(b.id);
  }
  return out;
}
const pinKey = (session, id) => `${session.systemId}:${id}`;
/** What the save keeps: { "system:body": version } for the pinned worlds not on version 1; null where there is none (a version 1 flight saves as it always did). */
export function packPins(session) {
  const out = {};
  for (const id of pinnedBodies(session)) { const v = versionOf(session.scene.byId[id]); if (v !== TERRAIN_V1) out[pinKey(session, id)] = v; }
  return Object.keys(out).length ? { pins: out } : null;
}
/**
 * A flight just loaded: each pinned world gets the version it was saved on (none written: version 1, the ground the craft stands on), every other the default. Where the default is 1 (the
 * default path, which draws only version 1) everything is 1.
 */
export function applyPins(session, saved) {
  const def = defaultVersion(), pinned = pinnedBodies(session), pins = (saved && saved.pins) || {};
  for (const b of session.scene.bodies) b.terrainVersion = def === TERRAIN_V1 ? TERRAIN_V1 : pinned.has(b.id) ? (PINNABLE.includes(pins[pinKey(session, b.id)]) ? pins[pinKey(session, b.id)] : TERRAIN_V1) : def;
}
/**
 * In flight: a world no craft of yours stands on any more, left on an old version, moves to the default once the eye (world km) is past RELEASE_R radii of its middle. Returns the ids moved
 * (none on the next call with the same state).
 */
export function reconcilePins(session, eye) {
  const def = defaultVersion(), out = [];
  let pinned = null;
  for (const b of session.scene.bodies) {
    if (versionOf(b) === def) continue;
    pinned ??= pinnedBodies(session);
    if (pinned.has(b.id) || Math.hypot(eye[0] - b.c[0], eye[1] - b.c[1], eye[2] - b.c[2]) <= RELEASE_R * b.R) continue;
    b.terrainVersion = def;
    out.push(b.id);
  }
  return out;
}
