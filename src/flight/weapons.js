// Weapons: what each fires and how it's mounted. Damage is relative to the game's pulse laser (combat.js LASER),
// and shaped by Elite Dangerous's own: a gimballed weapon does about four fifths of a fixed one's damage and
// holds a target within about 18° of the nose (players reckon its lock cone at 15° to 20°); a turret does a bit
// under half, but turns by itself after a target anywhere its own hull doesn't block, slowly, in three modes
// (target only, fire at will, forward fixed). Kinetic weapons fire rounds you can see flying out to their
// range: a multi-cannon's fast stream, a cannon's slow heavy shells. They hit a hull harder and a shield softer
// than a laser does, and they carry their ammunition. Pure: no DOM.
import { v3, rotate } from './world3d.js';

const DEG = Math.PI / 180;
/** How a weapon sits on its hardpoint. dmg: its damage against a fixed one's; cone: how far off the nose it reaches a target (rad); turn: how fast it slews (rad/s). */
export const MOUNTS = {
  fixed: { id: 'fixed', name: 'Fixed', dmg: 1, cone: 0, turn: 0, text: 'Fires where the nose points: the hardest hitting, if you can keep it on them.' },
  gimballed: { id: 'gimballed', name: 'Gimballed', dmg: 0.8, cone: 18 * DEG, turn: 3, text: 'Follows the target within about 18° of the nose, for four fifths of the damage.' },
  turret: { id: 'turret', name: 'Turreted', dmg: 0.45, cone: Math.PI, turn: 1.4, text: 'Turns by itself after the target, anywhere its own hull doesn\'t block, for under half the damage. Modes on the ship\'s panel.' },
};
/**
 * A turret's modes (Elite's three and one more): target only, the trigger firing them at what you've targeted;
 * fire at will, at any hostile in reach, the target first; auto fire, the same without the trigger, while the
 * hardpoints are out; forward fixed, held to the nose as fixed weapons.
 */
export const TURRET_MODES = ['target', 'atwill', 'auto', 'forward'];
export const TURRET_MODE_NAMES = { target: 'Target only', atwill: 'Fire at will', auto: 'Auto fire', forward: 'Forward fixed' };
/**
 * What each fires. laser: a beam, at once, out to LASER.range. kinetic: rounds at `speed` (km/s) out to `range`
 * (km), `rof` a second from each gun, each a share of the gun's damage; shieldK and hullK what a hit does to a
 * shield and to a hull against a laser's; ammo, rounds carried (restocked at a port).
 */
export const WEAPONS = {
  pulse: { kind: 'laser' }, burst: { kind: 'laser' }, beam: { kind: 'laser' },
  multicannon: { kind: 'kinetic', name: 'Multi-cannon', short: 'MC', speed: 1.6, range: 4, rof: 7.7, shieldK: 0.6, hullK: 1.15, ammo: 2100, rearm: 1, spread: 0.004, size: 1, c: [255, 225, 150] },
  cannon: { kind: 'kinetic', name: 'Cannon', short: 'CN', speed: 1.2, range: 3, rof: 0.5, shieldK: 0.7, hullK: 1.45, ammo: 120, rearm: 12, spread: 0.001, size: 2, c: [255, 190, 110] },
};
export const isKinetic = (w) => !!(WEAPONS[w] && WEAPONS[w].kind === 'kinetic');
/** What another ship carries: lasers mostly; some pirates multi-cannons, a few cannons (the same ship, the same guns). */
export function npcWeapon(role, id) {
  if (role !== 'pirate') return 'pulse';
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const u = (h >>> 0) / 4294967296;
  return u < 0.4 ? 'multicannon' : u < 0.55 ? 'cannon' : 'pulse';
}

/**
 * The hardpoints, as Elite has them: the guns fire only once they're out, which takes a moment (HP_DEPLOY_S); the
 * frame-shift drive (charging, supercruise, a jump) and a pad take them in. hp: { out (asked for), k (0 in, 1 out) };
 * mode: the ship's. Returns them a step on.
 */
export const HP_DEPLOY_S = 0.8;
export function hardpointStep(hp, dt, mode) {
  const out = mode === 'normal' && !!hp.out;
  return { out, k: Math.max(0, Math.min(1, (hp.k || 0) + ((out ? 1 : -1) * dt) / HP_DEPLOY_S)) };
}

/** The angle between two directions (rad). */
export const angleOf = (a, b) => Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.norm(a), v3.norm(b)))));
/**
 * Where to aim a round of `speed` (km/s) from `from` to meet something at `p` moving at `vel` (both relative to the
 * shooter's own motion): the point it'll be at when the round gets there; for a laser (speed 0, instant), where it is.
 */
export function lead(from, p, vel, speed) {
  if (!speed || !vel) return p;
  const d = v3.sub(p, from), a = v3.dot(vel, vel) - speed * speed, b = 2 * v3.dot(d, vel), c = v3.dot(d, d);
  let t;
  if (Math.abs(a) < 1e-9) t = b ? -c / b : 0;
  else { const disc = b * b - 4 * a * c; if (disc < 0) return p; const s = Math.sqrt(disc), t1 = (-b - s) / (2 * a), t2 = (-b + s) / (2 * a); t = Math.min(t1, t2) > 0 ? Math.min(t1, t2) : Math.max(t1, t2); }
  return t > 0 ? v3.add(p, v3.mul(vel, t)) : p;
}
/** A direction turned toward another by at most `max` radians, about the axis between them (a turret slewing). */
export function turnToward(cur, goal, max) {
  const a = angleOf(cur, goal);
  if (a <= max || a < 1e-6) return v3.norm(goal);
  let axis = v3.cross(cur, goal);
  if (v3.len(axis) < 1e-9) axis = v3.cross(cur, Math.abs(cur[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); // (straight behind: either way round)
  return v3.norm(rotate(v3.norm(cur), v3.norm(axis), max));
}
/**
 * Whether a shot from a hardpoint (`at`, in the ship's own frame, m: along its f, r, u) going `dir` (the same frame)
 * clears the ship's own hull. Two tests: it goes out from the face the hardpoint sits on (`face`, the way out from
 * it: up for a dorsal mount, down for a ventral one; if not given, the way out of the hull's ellipsoid there), not
 * back into the ship; and its line stays out of the hull, taken as an ellipsoid round the box (half extents `box`,
 * its middle at `center`) drawn in just under the hardpoint. So a turret on the back fires over the ship but not
 * down through it, and one under the nose fires down and ahead but not up through the bow.
 */
export function clearOfHull(at, dir, box, center = [0, 0, 0], face = null) {
  const d = v3.norm(dir), rel = v3.sub(at, center);
  const n = face || v3.norm([rel[0] / box[0] ** 2, rel[1] / box[1] ** 2, rel[2] / box[2] ** 2]);
  if (v3.dot(d, n) < -0.1) return false;
  const level = (q) => (q[0] / box[0]) ** 2 + (q[1] / box[1]) ** 2 + (q[2] / box[2]) ** 2;
  const k = Math.min(0.81, level(rel) * 0.9), ex = Math.max(box[0], box[1], box[2]) * 2.2, step = Math.max(0.5, ex / 60);
  for (let s = step; s <= ex; s += step) if (level(v3.add(rel, v3.mul(d, s))) < k) return false;
  return true;
}
/** The way out from a hardpoint's face: up for one on top, down for one underneath, else null (from the hull's shape). */
export const mountFace = (h) => (h.mount === 'top' ? [0, 0, 1] : h.mount === 'belly' ? [0, 0, -1] : null);
/**
 * Rounds in flight, a step: each moves on in its own frame's coordinates; one that passes within a target's reach
 * (its radius, km) hits it (onHit(round, target)), one past its range is spent. targets: [{ who, p (the rounds'
 * frame), R }]. Returns the rounds still flying.
 */
export function stepRounds(rounds, dt, targetsFor, onHit) {
  const out = [];
  for (const r of rounds) {
    const p1 = v3.add(r.p, v3.mul(r.v, dt)), step = v3.len(v3.mul(r.v, dt));
    let hit = null;
    for (const t of targetsFor(r)) {
      if (t.who === r.owner) continue;
      // the nearest the round's path this step comes to the target's middle
      const ab = v3.sub(p1, r.p), ap = v3.sub(t.p, r.p), L2 = v3.dot(ab, ab) || 1e-12, s = Math.max(0, Math.min(1, v3.dot(ap, ab) / L2));
      if (v3.len(v3.sub(t.p, v3.add(r.p, v3.mul(ab, s)))) < t.R) { hit = t; break; }
    }
    if (hit) { onHit(r, hit.who); continue; }
    r.p = p1; r.left -= step;
    if (r.left > 0) out.push(r);
  }
  return out;
}
