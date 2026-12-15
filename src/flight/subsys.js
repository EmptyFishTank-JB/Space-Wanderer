// A ship's subsystems, and shooting at one. Another ship in the black has five that matter: its drives, its power plant,
// its shield generator, its weapons and its sensors, each with an integrity (1 sound, 0 gone). With a ship targeted the
// pilot cycles through them (A+RB, A+LB) and the guns lay their hits on the one picked: a hit counts where it enters
// the hull (the ellipsoid its size makes), and each subsystem is reached from its own side of the hull: the drives
// from astern, the sensors from the nose, the shield generator from above, the weapons from below and ahead, the power
// plant from the flanks. A hit that lands near the picked one damages it hard (and the hull, as it always did); a hit
// near another wears it a little (collateral, with no pick as with one). The shields take a hit first, as ever: a
// subsystem is only reached once they're down. What a damaged one does: drives slow the ship, a damaged power plant
// recharges the capacitor slowly (and a destroyed one is the end of the ship), a damaged shield generator brings the
// shields back slowly (destroyed: never), damaged weapons fire less (destroyed: not at all) and damaged sensors lay the
// aim worse. Only ships the game flies as other ships have them (kind 'npc'); the player's own isn't hurt this way. Pure: no DOM.
import { v3 } from './world3d.js';
import { worldOf } from './craft.js';

/**
 * The subsystems: id, name, short (for a bar), at (where the hologram marks it, in the ship's own normalized frame:
 * x along its nose, y starboard, z up, each −1..1 of the hull's half extents), faces (where on the hull a hit has to land
 * to be near it, on the unit sphere of that frame), text.
 */
export const SUBS = [
  { id: 'drives', name: 'Drives', short: 'DRIVES', at: [-0.85, 0, 0], faces: [[-1, 0, 0]], text: 'From astern. Damaged, the ship slows and turns slowly; gone, it can hardly move.' },
  { id: 'power', name: 'Power plant', short: 'POWER', at: [-0.25, 0, 0], faces: [[-0.25, 1, 0], [-0.25, -1, 0]], text: 'From the flanks. Damaged, its capacitor recharges slowly; destroyed, the ship goes up.' },
  { id: 'shields', name: 'Shield generator', short: 'SHIELDS', at: [0.1, 0, 0.45], faces: [[0.1, 0, 1]], text: 'From above. Damaged, the shields come back slowly; gone, they never do.' },
  { id: 'weapons', name: 'Weapons', short: 'WEAPONS', at: [0.5, 0, -0.4], faces: [[0.5, 0, -1]], text: 'From below and ahead. Damaged, it fires less; gone, it can\'t, and it breaks off.' },
  { id: 'sensors', name: 'Sensors', short: 'SENSORS', at: [0.85, 0, 0.1], faces: [[1, 0, 0.1]], text: 'From the nose. Damaged, its aim is worse.' },
];
export const SUB_IDS = SUBS.map((s) => s.id);
export const subById = (id) => SUBS.find((s) => s.id === id) || null;
/** How hard a hit lands on the subsystem picked, and on one it only passes near (against the hull damage), and how near counts (chord on the unit sphere). */
export const SEL_K = 4.5, NEAR_K = 0.45, SEL_REACH = 0.8, NEAR_REACH = 0.55;
/** Under this a subsystem is gone. */
export const GONE = 0.02;

/** A new ship's: every subsystem sound. */
export const newSub = () => Object.fromEntries(SUB_IDS.map((k) => [k, 1]));
/** Ships with subsystems: the ones the game flies as other ships (not yours). */
export const hasSubs = (c) => !!c && c.kind === 'npc' && !!c.cls && !!c.spec;
/** A ship's subsystem integrity, 1 where it has none. */
export const integrity = (c, id) => (c && c.sub && c.sub[id] !== undefined ? c.sub[id] : 1);

// what a damaged one does
/** The share of its speed, thrust and turn a ship keeps with its drives as they are. */
export const driveK = (c) => { const i = integrity(c, 'drives'); return i <= GONE ? 0.12 : 0.3 + 0.7 * i; };
/** The share of its capacitor's recharge. */
export const powerK = (c) => 0.2 + 0.8 * integrity(c, 'power');
/** The share of its shield's recharge (the shields stay down once the generator's gone). */
export const shieldRegenK = (c) => integrity(c, 'shields');
/** The share of the time its guns fire (0 with them gone). */
export const weaponDuty = (c) => { const i = integrity(c, 'weapons'); return i <= GONE ? 0 : 0.3 + 0.7 * i; };
/** How well it lays its guns (the cone it fires in is scaled by this). */
export const sensorK = (c) => 0.45 + 0.55 * integrity(c, 'sensors');

/** A flight spec (craft.js) with the drives' share taken off: its speed, thrust and turn. */
export function scaleSpec(spec, k) {
  return { ...spec, vmax: spec.vmax * k, boost: spec.boost * k, accel: spec.accel * k, lat: spec.lat * k, rates: spec.rates.map((r) => r * (0.5 + 0.5 * k)) };
}
/** The ship's spec for its drives as they are: its own base, scaled (kept, so it's only made again when the drives change). */
export function applyDrives(c) {
  if (!c.specBase) c.specBase = c.spec;
  const k = driveK(c);
  if (c.specK !== k) { c.specK = k; c.spec = k >= 1 ? c.specBase : scaleSpec(c.specBase, k); }
  return c.spec;
}

// where a hit landed
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A world ray (km: from, a direction) in a ship's own normalized frame: its hull's ellipsoid is the unit sphere there. */
export function rayLocal(scene, c, from, dir) {
  const w = worldOf(scene, c), b = c.spec.box || [1, 1, 1];
  const rel = v3.mul(v3.sub(from, w.p), 1000);
  const o = [dot(rel, w.f) / b[0], dot(rel, w.r) / b[1], dot(rel, w.u) / b[2]];
  const d = v3.norm([dot(dir, w.f) / b[0], dot(dir, w.r) / b[1], dot(dir, w.u) / b[2]]);
  return { o, d };
}
/**
 * Where a ray (rayLocal's) enters the hull, on the unit sphere: its first crossing. One that only grazes by (a hit on the
 * aim assist's reach, from a gun mounted out on a wing) is taken as aimed at the middle of the hull, so it enters on the
 * side that faces the shooter.
 */
export function entryPoint(ray) {
  const b = dot(ray.o, ray.d), cc = dot(ray.o, ray.o) - 1, disc = b * b - cc;
  if (disc >= 0 && -b - Math.sqrt(disc) > 0) return v3.norm(v3.add(ray.o, v3.mul(ray.d, -b - Math.sqrt(disc))));
  return v3.norm(ray.o); // (from the shooter's side to the middle: where that line crosses the hull)
}
/** How near a point on the hull is to a subsystem's side of it (chord, 0 on it, 2 opposite). */
export const faceDist = (p, S) => Math.min(...S.faces.map((f) => v3.len(v3.sub(p, v3.norm(f)))));

/**
 * A hit's toll on subsystems: the hull damage (loss, of the whole hull) it did, landing along `part` ({ sel: the id of the
 * one the shooter's picked, from, dir (world) }). The one picked takes it hard if the hit's on its side; any that it
 * lands near take some. Returns what happened to one that crossed a line ({ id, state: 'damaged' | 'destroyed' }) or null.
 * The power plant's going takes the ship (its hull to nothing).
 */
export function subHit(scene, c, loss, part) {
  if (!hasSubs(c) || !(loss > 0) || !part || !part.from || !part.dir) return null;
  const sub = c.sub || (c.sub = newSub()), E = entryPoint(rayLocal(scene, c, part.from, part.dir));
  let note = null;
  for (const S of SUBS) {
    const sel = part.sel === S.id, reach = sel ? SEL_REACH : NEAR_REACH, d = faceDist(E, S);
    if (d >= reach) continue;
    const k = (sel ? SEL_K : NEAR_K) * (0.4 + 0.6 * (1 - d / reach)), was = sub[S.id];
    if (was <= 0) continue;
    sub[S.id] = Math.max(0, was - loss * k);
    if (sub[S.id] <= GONE) { sub[S.id] = 0; note = { id: S.id, state: 'destroyed' }; }
    else if (was > 0.5 && sub[S.id] <= 0.5 && !(note && note.state === 'destroyed')) note = { id: S.id, state: 'damaged' };
  }
  if (sub.power <= 0 && c.hull > 0) { c.hull = 0; note = { id: 'power', state: 'destroyed' }; }
  if (note) c.subNote = note;
  return note;
}

/** The subsystem cycled to from i (−1: none, the hull as a whole), by d (1, −1): round the five and the hull. */
export function cycleSub(i, d) {
  const n = SUBS.length;
  let j = i + (d < 0 ? -1 : 1);
  if (j >= n) j = -1;
  if (j < -1) j = n - 1;
  return j;
}
/** A ship's subsystems as the target panel and the hologram show them: { sel (id or null), name, integ, at, list: [{ id, name, short, integ, sel }] }. */
export function subView(c, selId = null) {
  const list = SUBS.map((S) => ({ id: S.id, name: S.name, short: S.short, integ: integrity(c, S.id), sel: S.id === selId }));
  const S = subById(selId);
  return { sel: S ? S.id : null, name: S ? S.name : null, integ: S ? integrity(c, S.id) : 1, at: S ? S.at : null, list };
}
