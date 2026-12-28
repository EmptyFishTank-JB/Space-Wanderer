// Fighting. Ships carry shields over their hulls and a pair of forward lasers
// drawing on a weapons capacitor. A laser hits what's on its line, within a
// small cone of aim assist, out to its range; the shield takes it first and
// comes back a few seconds after the last hit; then the hull. Other ships
// fly the same physics as you (craft.js), steered by a small mind: pirates
// press an attack, break off when they get too close and come round again,
// and run when they're badly hurt; patrols go for whoever is wanted; traders
// run. Pure: no DOM.
import { v3 } from './world3d.js';
import { makeCraft, worldOf, dirToWorld, fromWorld, ortho } from './craft.js';
import { CLASSES } from './traffic.js';
import { hash, strHash } from '../render/gfx.js';
import { subHit, powerK, shieldRegenK, weaponDuty, sensorK, integrity, GONE } from './subsys.js';

export const LASER = { range: 3, dps: 0.24, hullK: 0.55, cone: 0.06, drain: 0.3, recharge: 0.16 };
export const SHIELD = { regen: 0.07, delay: 5, down: 9 };
const NAMES = ['Grin', 'Hollow Crown', 'Rust Saint', 'Mercy', 'Black Tithe', 'Nine Lives', 'Carrion', 'Sly Fortune', 'Toll', 'Ember Jack', 'Bad Penny', 'Gallows'];

/** Flight characteristics for a ship of a class: fighters are quick and nimble, haulers aren't. */
export function specFor(cls) {
  const nimble = Math.max(0.4, Math.min(1.6, 70 / cls.len));
  return {
    vmax: 0.2 + 0.12 * nimble, boost: 0.34 + 0.16 * nimble, rev: 0.08, accel: 0.04 + 0.04 * nimble, lat: 0.05,
    rates: [0.6 + 0.5 * nimble, 0.45 + 0.35 * nimble, 1.2 + 1.0 * nimble], sc: false,
    box: [cls.len / 2, cls.wid / 2, cls.hgt / 2], boxC: [0, 0, 0], clear: cls.hgt / 2000, name: cls.name,
  };
}

/**
 * A ship that fights (or runs): a craft in the same frame as `near` (a craft),
 * `off` km away along the world direction `dir`, facing `face`.
 * role: 'pirate' | 'patrol' | 'trader'.
 */
export function makeFighter(scene, role, seed, near, dir, off, face, cls = null) {
  const h = strHash(`${seed}`);
  cls = cls || (role === 'patrol' ? CLASSES.find((c) => c.id === 'tern') : role === 'pirate' ? CLASSES[[1, 4, 3][Math.floor(hash(h, 1) * 3)]] : CLASSES[Math.floor(hash(h, 1) * CLASSES.length)]);
  const W = worldOf(scene, near);
  const P = v3.add(W.p, v3.mul(v3.norm(dir), off));
  const c = makeCraft('ship', fromWorld(scene, near.fr, P), [1, 0, 0], [0, 0, 1], near.fr);
  const o = ortho(dirFrom(scene, near.fr, face), dirFrom(scene, near.fr, [0, 0, 1]));
  c.f = o.f; c.r = o.r; c.u = o.u; c.v = near.v.slice();
  c.kind = 'npc'; c.spec = specFor(cls); c.cls = cls; c.gear = false; c.throttle = 0.8;
  c.role = role; c.shield = 1; c.hull = 1; c.cap = 1; c.lastHit = -99; c.dmgK = role === 'patrol' ? 0.5 : role === 'pirate' ? 0.42 : 0.3;
  c.id = `f:${seed}`;
  c.name = role === 'pirate' ? NAMES[Math.floor(hash(h, 2) * NAMES.length)] : `${cls.name} ${['Warden', 'Sentry', 'Vigil', 'Keeper'][Math.floor(hash(h, 3) * 4)]}`;
  c.wanted = role === 'pirate';
  c.bounty = role === 'pirate' ? 2000 + Math.round(hash(h, 4) * 60) * 100 : 0;
  c.ai = { state: 'attack', t: 0, side: hash(h, 5) < 0.5 ? 1 : -1, skill: 0.5 + hash(h, 6) * 0.5 };
  return c;
}
const dirFrom = (scene, fr, d) => { const q0 = fromWorld(scene, fr, [0, 0, 0]), q1 = fromWorld(scene, fr, d); return v3.norm(v3.sub(q1, q0)); };

/** The pilot's hands for an NPC this step: { input, fire }. enemy: the craft it's after (or running from), or null. */
export function aiInput(scene, c, enemy, dt) {
  const me = worldOf(scene, c), ai = c.ai;
  ai.t += dt;
  if (!enemy) return { input: { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, fire: false };
  const them = worldOf(scene, enemy);
  const rel = v3.sub(them.p, me.p), dist = v3.len(rel);
  // what to do. Subsystems (subsys.js): with its weapons gone a ship breaks off; with its drives gone it can't (a ship that
  // would run, with nothing to run on, gives up: it stops and says so)
  const disarmed = integrity(c, 'weapons') <= GONE;
  if (c.role === 'trader' || c.role === 'miner' || (c.role === 'pirate' && c.hull < 0.25) || disarmed) ai.state = 'flee';
  else if (ai.state === 'attack' && dist < 0.32) { ai.state = 'break'; ai.t = 0; }
  else if (ai.state === 'break' && ai.t > 3 + 2 * (1 - ai.skill)) { ai.state = 'attack'; ai.t = 0; }
  if (ai.state === 'flee' && integrity(c, 'drives') <= GONE) {
    c.surrendered = true; c.throttle = 0;
    return { input: { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, fire: false };
  }
  let want;
  if (ai.state === 'flee') want = v3.mul(rel, -1);
  else if (ai.state === 'break') want = v3.add(v3.mul(v3.norm(rel), -0.3), v3.mul(v3.norm(v3.cross(rel, me.u)), ai.side));
  else want = rel;
  want = v3.norm(want);
  const lx = v3.dot(want, me.f), ly = v3.dot(want, me.r), lz = v3.dot(want, me.u);
  const gain = 2.5 + 2 * ai.skill;
  let pitch = Math.max(-1, Math.min(1, lz * gain)), yaw = Math.max(-1, Math.min(1, ly * gain));
  if (lx < 0 && Math.abs(lz) < 0.2 && Math.abs(ly) < 0.2) pitch = 1; // straight behind: pull round
  // a ship with a subsystem picked out on it (aimedUntil: the pilot's lock holds one) jinks, a little off its line, as it comes in
  if (ai.state === 'attack' && (c.aimedUntil ?? -1) > scene.t) { yaw = Math.max(-1, Math.min(1, yaw + 0.5 * Math.sin(ai.t * 2.6 + ai.side))); pitch = Math.max(-1, Math.min(1, pitch + 0.35 * Math.cos(ai.t * 2.1))); }
  const roll = Math.max(-1, Math.min(1, ly * 1.5 * (lx > 0 ? 1 : 0)));
  c.throttle = ai.state === 'attack' ? (dist > 1.4 ? 1 : dist > 0.7 ? 0.6 : 0.35) : 1;
  const ahead = v3.dot(v3.norm(rel), me.f);
  let fire = ai.state === 'attack' && dist < LASER.range * 0.85 && ahead > Math.cos(LASER.cone * (0.7 + ai.skill) * sensorK(c)) && c.cap > 0.2;
  // damaged weapons fire a share of the time, gone ones never
  const duty = weaponDuty(c);
  if (duty < 1) fire = fire && ((ai.t * 1.7) % 1) < duty;
  return { input: { pitch, yaw, roll, up: 0, side: 0, boost: ai.state !== 'attack' && dist < 1.5 }, fire };
}

/** The radius (km) a laser has to come within to hit a craft. */
export const sizeOf = (c) => (c.spec.box ? Math.max(c.spec.box[0], c.spec.box[1]) / 1000 : 0.02);

/**
 * Fire for dt seconds: a beam from each gun's muzzle (`muzzles`, world km; the
 * nose if none are given), straight along the nose, and what each hits (the
 * nearest of `targets` on its line within range). The damage is shared among
 * the guns, so a target only some of them are on takes only their share (alike, or each its own: opt.shares).
 * Drains the capacitor. Returns { from, to, hit, beams: [{ from, to, hit }] }
 * (world km; from, to and hit those of the first beam to hit), or null with
 * the capacitor flat.
 */
export function shoot(scene, c, targets, dt, muzzles = null, opt = {}) {
  if (c.cap <= 0.02) return null;
  const me = worldOf(scene, c);
  const guns = muzzles && muzzles.length ? muzzles : [v3.add(me.p, v3.mul(me.f, sizeOf(c) * 0.8))];
  // opt.dirs: each gun's own way (a gimbal or a turret laid on something), else the nose; opt.of: how many guns
  // there are in all, when only some of them fire; opt.k: their mount's share of a fixed gun's damage
  const of = opt.of || guns.length;
  // opt.shares / opt.drains: each gun's own share of the damage and of the draw on the capacitor, when the guns aren't
  // alike (a medium burst laser beside a small pulse laser: src/flight/loadout.js gunNumbers); else all alike, 1/of each
  const drained = opt.drains ? opt.drains.reduce((a, d) => a + d, 0) : guns.length / of;
  c.cap = Math.max(0, c.cap - LASER.drain * (c.drainK ?? 1) * dt * drained);
  const shareOf = (i) => (LASER.dps * (c.dmgK ?? 1) * (opt.k ?? 1) * dt) * (opt.shares ? opt.shares[i] : 1 / of);
  const beams = [];
  guns.forEach((from, i) => {
    const f = (opt.dirs && opt.dirs[i]) || me.f;
    let hit = null, hd = Infinity, hp = null;
    for (const t of targets) {
      if (t === c || t.dead) continue;
      const tp = worldOf(scene, t).p, d = v3.sub(tp, from), dist = v3.len(d);
      if (dist > LASER.range + sizeOf(t) || dist < 1e-6) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(d, f) / dist)));
      if (ang < LASER.cone + Math.atan(sizeOf(t) / dist) && dist < hd) { hd = dist; hit = t; hp = tp; }
    }
    // straight out of the barrel: where it meets the target, level with it along the beam
    const to = hit ? v3.add(from, v3.mul(f, Math.max(0, v3.dot(v3.sub(hp, from), f)))) : v3.add(from, v3.mul(f, LASER.range));
    if (hit) damage(scene, hit, shareOf(i), c, null, { sel: opt.sub && opt.sub.target === hit.id ? opt.sub.part : null, from, dir: f });
    beams.push({ from, to, hit });
  });
  const first = beams.find((b) => b.hit) || beams[0];
  return { from: first.from, to: first.to, hit: first.hit, beams };
}

/** Damage (in shields' worth): the shield takes it first, the hull the rest. Marks who did it. */
export function damage(scene, c, amount, by = null, vs = null, part = null) {
  // part: where along what line it struck ({ sel: the subsystem the shooter's picked, from, dir (world) }): what subsystems it reaches (subsys.js), once the shield's down
  // vs: what the weapon does to a shield and to a hull against a laser ({ shield, hull }: a kinetic round less, more)
  const sK = vs ? vs.shield : 1, hK = vs ? vs.hull : 1;
  c.lastHit = scene.t;
  if (by) c.lastBy = by;
  // where it struck, in the craft's own frame (along its f, r, u), for the shield's hologram to ripple from
  if (c.fr && c.f) {
    const me = worldOf(scene, c), d = by && by.fr ? v3.sub(worldOf(scene, by).p, me.p) : me.f, l = v3.len(d) || 1;
    // (a laser hits every frame it touches: a new ripple only once the last from that way has had time to spread)
    const dir = [v3.dot(d, me.f) / l, v3.dot(d, me.r) / l, v3.dot(d, me.u) / l];
    c.hits = (c.hits || []).filter((h) => scene.t - h.t < 2);
    const last = c.hits[c.hits.length - 1];
    if (!last || scene.t - last.t > 0.3 || v3.dot(last.dir, dir) < 0.9) { c.hits.push({ t: scene.t, dir, shield: c.shield > 0 }); c.hits = c.hits.slice(-8); }
  }
  if (c.shield > 0) {
    const k = c.shieldK ?? 1, toShield = (amount * sK) / k; // a stronger shield takes each hit for less
    const over = (Math.max(0, toShield - c.shield) * k) / sK;
    c.shield = Math.max(0, c.shield - toShield);
    if (c.shield === 0) c.shieldDownAt = scene.t;
    amount = over;
  }
  if (amount > 0) {
    const loss = (amount * LASER.hullK * hK) / (c.armor ?? 1); // a heavier hull takes more
    c.hull = Math.max(0, c.hull - loss);
    if (part) subHit(scene, c, loss, part);
  }
  if (c.hull <= 0) c.dead = true;
  return c.dead;
}

/** Shields come back once you've stopped taking hits; the capacitor refills. */
export function recover(scene, c, dt) {
  if (c.shield === undefined) return;
  const wait = c.shield <= 0 ? SHIELD.down : SHIELD.delay;
  // the power distributor (c.pips: half pips to systems, engines, weapons; 4 each is balanced) speeds the shields and the guns' recharge
  const P = c.pips || [4, 4, 4];
  if ((c.off && c.off.shield) || c.silent || integrity(c, 'shields') <= GONE) c.shield = 0; // the shield generator switched off (or silent running, or shot away): no shields, none coming back
  else if (scene.t - (c.lastHit ?? -99) > wait) c.shield = Math.min(1, c.shield + SHIELD.regen * (0.4 + 0.15 * P[0]) * shieldRegenK(c) * dt); // (a damaged generator: slower)
  c.cap = Math.min(1, (c.cap ?? 1) + LASER.recharge * (c.capK ?? 1) * (0.4 + 0.15 * P[2]) * powerK(c) * dt);
}

/** World direction behind and to the side of a craft, for something coming up on it. */
export function behind(scene, c, k = 0.5) {
  const w = worldOf(scene, c);
  return v3.norm(v3.add(v3.mul(w.f, -1), v3.mul(w.r, k)));
}

export { dirToWorld };

// ───────── a giant's air: nobody chases you into the clouds ─────────
/** Over this pressure (bar), the top of a giant's main cloud deck, pirates and police chasing you break off and leave. */
export const CHASE_BAR = 0.6;
/** Over this pressure (bar), no random pirate finds you and the police don't come down for you (they wait for you to climb out). */
export const QUIET_BAR = 0.3;
/**
 * The share of the usual odds of a random pirate in a giant's air, by the pressure where you are (bar; 0 out of one):
 * all of them in thin air over the clouds (to 0.05 bar), fading to none at QUIET_BAR.
 */
export const giantAirOdds = (bar) => (bar <= 0.05 ? 1 : bar >= QUIET_BAR ? 0 : 1 - (bar - 0.05) / (QUIET_BAR - 0.05));
