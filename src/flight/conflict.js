// Combat zones: where two of a system's minor factions are at war, places near
// its worlds where their ships fight it out, wave after wave, until one side
// has lost enough to give up the field. A pilot can join either side and is
// paid in combat bonds for each enemy ship destroyed, claimed at a port in the
// system, with a bonus for being on the winning side. Made from the system's
// profile and seed, the same every visit. Pure: no DOM.
import { systemProfile } from '../space/atlas.js';
import { hash, strHash } from '../render/gfx.js';
import { v3 } from './world3d.js';

/** A zone's intensity: ships per side at once, how many a side can lose before it gives up, what a kill pays. */
export const CZ = {
  Low: { label: 'Low Intensity', ships: 2, lose: 8, bond: 2500, bonus: 15000, classes: ['wren', 'tern'] },
  Medium: { label: 'Medium Intensity', ships: 3, lose: 12, bond: 4500, bonus: 30000, classes: ['tern', 'wren', 'barrow'] },
  High: { label: 'High Intensity', ships: 4, lose: 16, bond: 7500, bonus: 60000, classes: ['tern', 'barrow', 'mule'] },
};
const LEVELS = ['Low', 'Low', 'Medium', 'Medium', 'High'];

/** The war in a system, if there is one: { a, b } (the two minor factions' names), or null. */
export function warIn(seed, sysId, space) {
  const P = systemProfile(seed, sysId, space);
  if (!P || !P.inhabited || P.minor.length < 2) return null;
  const at = P.minor.filter((m) => m.state === 'War' || m.state === 'Civil Unrest' || m.state === 'Civil War');
  if (!at.length) return null;
  const a = at[0], b = at[1] || P.minor.find((m) => m !== a);
  return { a: a.name, b: b.name, civil: a.state === 'Civil Unrest' || a.state === 'Civil War' };
}

/**
 * The combat zones in a system at war: [{ id, name, intensity, a, b, bodyId, off (km from the world), p (world, now) }].
 * scene: the system as it is now (for where its worlds are).
 */
export function zonesIn(scene, seed, space) {
  const war = warIn(seed, scene.sys.id, space);
  if (!war) return [];
  const worlds = scene.bodies.filter((b) => b.kind !== 'star' && b.kind !== 'belt' && !(b.b && (b.b.minor || b.b.noPorts))); // (not a small body: Sol's moonlets, asteroids, comets; nor a frontier world set by hand)
  if (!worlds.length) return [];
  const h = strHash(`${scene.sys.id}:cz`), n = 1 + Math.floor(hash(h, 1) * 3);
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = worlds[Math.floor(hash(h, 10 + i) * worlds.length)];
    const az = hash(h, 20 + i) * Math.PI * 2, el = (hash(h, 30 + i) - 0.5) * 0.6, d = b.R * (3 + hash(h, 40 + i) * 3) + 400;
    const off = [Math.cos(el) * Math.cos(az) * d, Math.cos(el) * Math.sin(az) * d, Math.sin(el) * d];
    const intensity = LEVELS[Math.floor(hash(h, 50 + i) * LEVELS.length)];
    out.push({ id: `cz:${i}`, name: `${war.civil ? 'Civil War' : 'Combat'} Zone [${CZ[intensity].label}]`, intensity, a: war.a, b: war.b, bodyId: b.id, near: b.name, off, p: v3.add(b.c, off) });
  }
  return out;
}

/** A zone's fight as it stands: { lost: { a, b } (ships each side has lost), over (the side that won, or null) }. */
export function newFight() { return { lost: { a: 0, b: 0 }, over: null, mine: 0 }; }
/** A ship of `side` lost: the tally, and whether that ends it (the other side has won). Returns the winner, or null. */
export function shipLost(fight, side, intensity) {
  if (fight.over) return null;
  fight.lost[side]++;
  if (fight.lost[side] >= CZ[intensity].lose) { fight.over = side === 'a' ? 'b' : 'a'; return fight.over; }
  return null;
}
