// The game, saved: your flight as it stands, kept in the browser and picked
// up where you left it. The system you're in and its clock, the ship and
// whatever else of yours is out (the skiff, the rover, you in your suit),
// the ships about you and what's drifting, your target, the comms, how far
// a giant's clouds have flowed (the weather clock's lead), and where
// you are aboard or on a station's concourse. The world's clock stops while
// you're away: the planets, the station's turn and the traffic come back
// exactly as you left them. Your record (credits, missions and the rest)
// is kept beside it by career.js. Pure: no DOM.
import { MW1, MW1_SEED } from '../space/world.js';
import { systemScene, advance } from './world3d.js';
import { SPEC, ortho, toWorld } from './craft.js';
import { arrivalDistance, ARRIVE } from './arrival.js';
import { specFor } from './combat.js';
import { typeOf } from './shiptypes.js';
import { migrateFlightSave } from '../persist/rename-drives.js';
import { writeLater, flushWrites, dropWrites } from '../persist/write-behind.js';
import { packMarks, unpackMarks, wpNum, markById } from './waypoint.js';
import { packPins, applyPins } from './terrain-version.js';
import { packRingPins, applyRingPins } from './ring-version.js';
import { ringAt } from './rings.js';

/** The ring a craft is in (rings.js ringAt, within 8 km of its layer, as the flight's own rocks are made), or null: for the ring versions' pins (ring-version.js). */
export const craftRing = (s, c) => { try { return c && c.fr && Array.isArray(c.p) && c.mode !== 'docked' && c.fr.kind !== 'station' ? ringAt(s.scene, toWorld(s.scene, c.fr, c.p), 8) : null; } catch { return null; } };
import { iceGiantAt, keepNextWorld, nextWorldKept, releaseNextWorldsBut } from '../space/authored.js';

export const FLIGHT_KEY = 'terrarium.flight';
export const SAVE_VERSION = 1;
const MINE = ['ship', 'skiff', 'rover', 'suit'];
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

/** A gravity cross's hold on the ship (gravity-cross.js): never saved, a save mid-cross is the pre-cross state, and one after the switch the ship in plain gravitational cruise. */
const TRANSIENT = new Set(['cross', 'crossGo', 'crossCancel', 'crossDeep']);
/** A craft as plain data: all of it but its spec (found again from its kind), and the ship that last shot it by name. */
export function packCraft(c, names = new Map()) {
  if (!c) return null;
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'spec' || TRANSIENT.has(k)) continue;
    out[k] = k === 'lastBy' ? (v && names.has(v) ? names.get(v) : null) : v;
  }
  return clone(out);
}
function unpackCraft(o) {
  if (!o) return null;
  const c = clone(o);
  // (its attitude squared right-handed, as frames are made now: one saved the old way, r = u × f, would show the view
  // as in a mirror)
  if (c.f && c.u && c.r) { const b = ortho(c.f, c.u); c.f = b.f; c.r = b.r; c.u = b.u; }
  c.spec = c.kind === 'npc' ? specFor(c.cls) : c.kind === 'ship' && c.type ? typeOf(c.type).spec : SPEC[c.kind]; // a shipyard ship: its own handling
  // saved mid-glide: it goes on from where it was (the target's resolved again as it flies); one that can't (its state
  // gone, or out of its world's turning frame) is put into normal flight, no faster than the ship's top speed
  if (c.mode === 'glide' && !(c.glide && c.glide.body && c.glide.to && c.glide.v > 0 && c.fr && c.fr.kind === 'spin' && c.fr.id === c.glide.body)) {
    c.mode = 'normal'; c.glide = null;
    if (!Array.isArray(c.v) || !c.v.every(Number.isFinite)) c.v = [0, 0, 0];
    const sp = Math.hypot(...c.v), top = (c.spec && c.spec.vmax) || 0.26;
    if (sp > top) c.v = c.v.map((x) => (x * top) / sp);
    c.throttle = Math.min(1, Math.max(0, Math.min(sp, top) / top));
  }
  return c;
}

/** The flight as plain data, with `extra` (which craft you're in, where you stand aboard) kept beside it. */
export function packSession(s, extra = {}) {
  const names = new Map();
  for (const k of MINE) if (s[k]) names.set(s[k], k);
  for (const f of s.fighters) names.set(f, f.id);
  const out = {
    v: SAVE_VERSION, world: MW1, seed: s.seed, systemId: s.systemId, mt0: s.mt0, t: s.t, // (the galaxy it's in: world.js; a save carries it as the version tag of its world)
    wlead: s.wlead || 0, // (the weather clock's lead on the mission's time: how far a giant's clouds have flowed)
    marks: packMarks(s.marks), // (the surface waypoints, with the one in use as the target 'wp:N')
    target: s.target, views: clone(s.fcam ? { ...s.views, [s.fcam.kind]: s.fcam.from } : s.views), comms: clone(s.comms.slice(-12)),
    fighters: s.fighters.filter((f) => !f.dead).map((f) => packCraft(f, names)),
    loot: clone(s.loot), diverted: [...s.diverted], calm: s.calm, scT: s.scT, interdict: clone(s.interdict), lowFuel: !!s.lowFuel, inside: !!s.inside, route: clone(s.route || null), nv: !!s.nv, policeAt: s.policeAt ?? null,
    // what's under way: mapping probes in flight and each world's run so far, the ship on its way down to the rover,
    // the rover sent out from the helm (back to it when it's stowed)
    poiSeen: clone(s.poiSeen || []), probes: clone(s.probes || []), mapRuns: clone(s.mapRuns || {}), recall: clone(s.recall || null), roverFromHelm: !!s.roverFromHelm, deployOnDrop: !!s.deployOnDrop,
    station: s.scene && s.scene.station ? s.scene.station.id : null, // (the one the flight works with: a ship docked or inside is in its frame)
    ...clone(extra),
  };
  for (const k of MINE) out[k] = packCraft(s[k], names);
  releaseNextWorldsBut(s.seed, s.systemId); // (a world kept as generated in a system you've since left: the ice giant's there when you come back)
  out.nextWorld = nextWorldKept(s.seed, s.systemId) ? 'kept' : 'giant'; // (the world next out from Mavis 1102 as this flight has it: authored.js ICE_GIANT; a save from before it has none)
  const terrain = packPins(s); // (the worlds a craft of yours stands on, on a ground newer than version 1: terrain-version.js)
  if (terrain) out.terrain = terrain;
  const rings = s.scene ? packRingPins(s, (c) => craftRing(s, c)) : null; // (the rings a craft of yours is in, on the version they are on: ring-version.js)
  if (rings) out.rings = rings;
  return out;
}

const finite = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
/**
 * Whether a saved flight is whole enough to fly: the right version, in the Milky Way, a system, a ship with a place in it.
 * (A flight saved in the old galaxy, its own seed with no world or 'legacy', is not: src/persist/legacy.js moves the
 * career into the Milky Way, and the ship starts docked.)
 */
export function validSave(o) {
  return !!(o && o.v === SAVE_VERSION && o.seed === MW1_SEED && o.world === MW1 && o.systemId && Number.isFinite(o.mt0) && Number.isFinite(o.t)
    && o.ship && o.ship.fr && finite(o.ship.p) && finite(o.ship.v) && finite(o.ship.f) && finite(o.ship.u));
}

/**
 * Whether a save sits at the world the ice giant beside Mavis 1102 was remade from, as it was generated (authored.js
 * ICE_GIANT): a save from before the ice giant (no `nextWorld` in it) with a craft of yours in that world's frame or one
 * of its moons', gliding down to it, its marks or probes or map run there, or it your target; or a mission of yours
 * (`missions`: the career's) sending you there. A save written since says which it had ('kept' or 'giant').
 */
export function sitsAtNextWorld(o, space, missions = []) {
  if (!o) return false;
  if (o.nextWorld) return o.nextWorld === 'kept';
  const at = iceGiantAt(o.seed, space);
  if (!at || at.made !== 'remade' || at.systemId !== o.systemId) return false;
  const id = at.bodyId, its = (x) => typeof x === 'string' && (x === id || new RegExp(`^${id}m\\d+$`).test(x)); // (it, or one of its generated moons)
  for (const k of MINE) { const c = o[k]; if (c && ((c.fr && its(c.fr.id)) || (c.glide && its(c.glide.body)))) return true; }
  if (its(o.target)) return true;
  if (o.marks && Array.isArray(o.marks.list) && o.marks.list.some((m) => m && m.sys === o.systemId && its(m.body))) return true;
  if ((o.probes || []).some((p) => p && (its(p.body) || its(p.bodyId)))) return true;
  if (o.mapRuns && Object.keys(o.mapRuns).some(its)) return true;
  return (missions || []).some((m) => m && !m.done && (!m.system || m.system === o.systemId) && m.target && its(m.target.bodyId));
}

/** The flight again from its saved form: the scene rebuilt at the saved moment, every craft back with its spec. `missions`: the career's (sitsAtNextWorld). */
export function unpackSession(o, space, missions = []) {
  migrateFlightSave(o); // (a save from before the drives were renamed: its words brought up to date)
  if (sitsAtNextWorld(o, space, missions)) keepNextWorld(o.seed, o.systemId); // (a save at the world the ice giant was made from: it stays as it was)
  const mt = o.mt0 + o.t;
  const scene = systemScene(o.seed, o.systemId, space, mt);
  scene.t = o.t;
  advance(scene, mt);
  if (o.station) scene.station = (scene.stations || []).find((x) => x.id === o.station) || scene.station;
  const marks = unpackMarks(o.marks); // (a save from before the waypoints: none)
  const s = {
    seed: o.seed, scene, systemId: o.systemId, mt0: o.mt0, t: o.t, marks, target: wpNum(o.target) != null && !markById(marks, o.target) ? null : o.target || null, wlead: Number.isFinite(o.wlead) ? o.wlead : 0,
    views: { ship: 'bridge', skiff: 'chase', rover: 'cockpit', ...(o.views || {}) }, comms: o.comms || [],
    traffic: [], phases: {}, at: null, lowFuel: !!o.lowFuel, inside: !!o.inside,
    fighters: (o.fighters || []).map(unpackCraft), beams: [], booms: [], diverted: new Set(o.diverted || []),
    calm: o.calm || 0, scT: o.scT || 0, interdict: o.interdict || null, loot: o.loot || [], route: o.route || null, nv: !!o.nv, policeAt: o.policeAt ?? null,
    poiSeen: o.poiSeen || [], probes: o.probes || [], mapRuns: o.mapRuns || {}, recall: o.recall || null, roverFromHelm: !!o.roverFromHelm, deployOnDrop: !!o.deployOnDrop,
  };
  scene.wlead = s.wlead; // (a save from before the weather clock: its clouds from the mission's time)
  for (const k of MINE) s[k] = unpackCraft(o[k]);
  for (const k of MINE) clearOfStar(scene, s[k]); // (a save from before the catalog giants had their size: a ship that was near a dwarf Betelgeuse is inside the real one)
  applyPins(s, o.terrain); // (before any height is asked: a world a craft stands on keeps the ground it was saved on; docs/terrain/contract.md)
  applyRingPins(s, o.rings, (c) => craftRing(s, c)); // (a ring a craft is in keeps the solid rocks it was saved with: a save from before ring versions, version 1; docs/ring-rocks/README.md)
  // who shot whom, by name again
  const byName = new Map([...MINE.filter((k) => s[k]).map((k) => [k, s[k]]), ...s.fighters.map((f) => [f.id, f])]);
  for (const c of [...MINE.map((k) => s[k]), ...s.fighters]) if (c && c.lastBy != null) c.lastBy = byName.get(c.lastBy) || null;
  return s;
}

/**
 * A craft saved in the star's frame closer to the star than an arrival may be (ARRIVE.minRadii: so inside it, its push or its
 * emergency drop), moved back out along the same line to where a jump drops a ship there (arrivalDistance), at rest. That only
 * happens to a save from before the catalog's giants had their published size (system.js realStar: Betelgeuse was a 0.39 R☉
 * dwarf); anything else is left as it is. Returns whether it moved it.
 */
export function clearOfStar(scene, c) {
  if (!c || !c.fr || c.fr.kind !== 'star' || !Array.isArray(c.p) || !scene || !scene.star) return false;
  const R = scene.star.R, d = Math.hypot(c.p[0], c.p[1], c.p[2]);
  if (!(d < R * ARRIVE.minRadii)) return false;
  const D = arrivalDistance(scene), u = d > 1e-9 ? c.p.map((v) => v / d) : [1, 0, 0];
  c.p = u.map((v) => v * D); c.v = [0, 0, 0];
  if (c.sc != null) c.sc = 30;
  return true;
}

export function loadFlight(storage = globalThis.localStorage) {
  flushWrites(); // (a save still waiting is written first)
  try { const o = migrateFlightSave(JSON.parse(storage && storage.getItem(FLIGHT_KEY))); return validSave(o) ? o : null; } catch { return null; }
}
export function saveFlight(o, storage = globalThis.localStorage) {
  if (!storage) return false;
  writeLater(storage, FLIGHT_KEY, () => JSON.stringify(o)); // (between frames: persist/write-behind.js; o is the packed flight, made now)
  return true;
}
export function clearFlight(storage = globalThis.localStorage) {
  dropWrites(FLIGHT_KEY); // (a save still waiting would bring it back)
  try { if (storage) storage.removeItem(FLIGHT_KEY); } catch { /* nothing to clear */ }
}
