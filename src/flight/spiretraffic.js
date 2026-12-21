// The traffic at an aerostat (aerostat.js): ships coming down to its pads and going again. Every couple of
// minutes a ship drops out of gravitational cruise a dozen km off, upwind and high, flies in, slows over its pad, turns to
// face out along the pad's arm and sets down. It sits a while, lifts, climbs away out along its arm and up, and
// jumps out. Like the station's traffic (traffic.js), each visit is a pure function of the session's time: nothing
// to step, nothing to save. The pads go round in turn (four visits apart), so no two ships share one; the pad
// you're given is one none of them wants soon. Pure: no DOM.
import { v3 } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';
import { CLASSES } from './traffic.js';
import { spireWorld, AERO_KINDS } from './aerostat.js';

const SAGAN_AP = { id: 'sagan', kind: 'spire' }; // (the spire, the default: the first aerostat there was)

export const SPIRE_SLOT_S = 110; // a new visit every 110 s
// a visit's legs (s): the drop from gravity drive, the approach, the stay, the climb away, the jump
const T_DROP = 6, T_APP = 95, T_OUT = 70, T_JUMP = 5;
const STAY = [60, 170];
const ADJ = ['Amber', 'Cloud', 'High', 'Storm', 'Drifting', 'Rust', 'Patient', 'Windward', 'Lofty', 'Copper', 'Quiet', 'Low'];
const NOUN = ['Kite', 'Sounding', 'Ballast', 'Updraft', 'Lantern', 'Gull', 'Tether', 'Thermal', 'Ledger', 'Bellows', 'Vane', 'Errand'];

const ease = (u) => u * u * (3 - 2 * u);
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
function along(legs, u) {
  for (let i = 1; i < legs.length; i++) {
    const [u0, p0] = legs[i - 1], [u1, p1] = legs[i];
    if (u <= u1) return lerp(p0, p1, ease(Math.max(0, (u - u0) / (u1 - u0))));
  }
  return legs[legs.length - 1][1].slice();
}

/** The k-th visit to a system's aerostat (the spire if none's given): who, which pad, and when each leg starts (s). */
export function spireVisit(sysId, k, ap = SAGAN_AP) {
  const sagan = ap.id === 'sagan', h = strHash(sagan ? `${sysId}:spire:${k}` : `${sysId}:${ap.id}:${k}`), nPads = AERO_KINDS[ap.kind].pads().length;
  const cls = CLASSES[Math.floor(hash(h, 2) * CLASSES.length)];
  const A = k * SPIRE_SLOT_S + hash(h, 1) * 20, stay = STAY[0] + hash(h, 3) * (STAY[1] - STAY[0]);
  const t = { in: A, app: A + T_DROP, pad: A + T_DROP + T_APP };
  t.out = t.pad + stay; t.jump = t.out + T_OUT; t.gone = t.jump + T_JUMP;
  return {
    k: sagan ? `s${k}` : `${ap.id}${k}`, id: sagan ? `npc:s${k}` : `npc:${ap.id}${k}`, kind: ap.kind, cls, name: `${ADJ[Math.floor(hash(h, 4) * ADJ.length)]} ${NOUN[Math.floor(hash(h, 5) * NOUN.length)]}`,
    callsign: `${cls.name.toUpperCase().slice(0, 2)}-${100 + Math.floor(hash(h, 10) * 900)}`, pad: 1 + (((k % nPads) + nPads) % nPads), t,
    az: (hash(h, 6) - 0.5) * 1.2, az2: (hash(h, 8) - 0.5) * 1.2, // where it comes in from, and climbs away to (rad off its pad's arm)
  };
}

/** The visits under way at time t. */
export function spireVisitsAt(sysId, t, ap = SAGAN_AP) {
  const out = [], span = 20 + T_DROP + T_APP + STAY[1] + T_OUT + T_JUMP;
  for (let k = Math.floor((t - span) / SPIRE_SLOT_S); k <= Math.floor(t / SPIRE_SLOT_S); k++) {
    const v = spireVisit(sysId, k, ap);
    if (t >= v.t.in && t < v.t.gone) out.push(v);
  }
  return out;
}

/** How far round a pad's middle a ship lifting off holds it, past the pad's own edge (m). */
export const PAD_CLEAR_M = 40;
/**
 * The pads an aerostat can't give you now: one a visiting ship is coming down to (dropped in, or dropping in within
 * `lead` s) or sitting on, and one it has lifted off until it's clear of the pad and a small radius round its middle
 * (the pad's own radius and PAD_CLEAR_M more). A ship due later to the pad you're given goes elsewhere (the pilot's
 * traffic diverts it), so these are all that count. Every pad can be taken at once; a pad's free again as soon as the
 * ship on it has flown clear.
 */
export function spirePadsTaken(sysId, t, ap = SAGAN_AP, lead = 30) {
  const K = AERO_KINDS[ap.kind], pads = K.pads(), R = K.padR() + PAD_CLEAR_M, top = K.padTop(), taken = new Set();
  for (const v of spireVisitsAt(sysId, t + lead, ap)) if (v.t.in <= t + lead && t < v.t.out) taken.add(v.pad);
  for (const v of spireVisitsAt(sysId, t, ap)) {
    if (t < v.t.out) { taken.add(v.pad); continue; }
    // (lifted off: still over it, or close round it)
    const P = pads[v.pad - 1], q = spireLegAt(v, t).p;
    if (Math.hypot(q[0] - P.x, q[1] - P.y, q[2] - top) < R) taken.add(v.pad);
  }
  return [...taken];
}

/** The spire's pads that traffic is on, or will be within `ahead` s. */
export function spirePadsBusy(sysId, t, ahead = 300, ap = SAGAN_AP) {
  const busy = new Set();
  for (let k = Math.floor((t - 600) / SPIRE_SLOT_S); k <= Math.floor((t + ahead) / SPIRE_SLOT_S); k++) {
    const v = spireVisit(sysId, k, ap);
    if (v.t.app < t + ahead && v.t.jump > t) busy.add(v.pad);
  }
  return [...busy];
}

/**
 * Where a visit is at t, in the spire's own frame (m: x along its f, y along r, z along u, from its middle):
 * { phase ('in' | 'approach' | 'docked' | 'out' | 'jump'), p, face, up, thrust, flash, gear }.
 */
export function spireLegAt(v, t) {
  // its lanes, as its aerostat's kind lays them (the spire's along a pad's arm; the carrier's down the deck)
  const K = AERO_KINDS[v.kind || 'spire'], pad = K.pads()[v.pad - 1], Ln = K.lanes(pad, v.cls.hgt, v.az, v.az2);
  const { drop, inLegs, outLegs, sit, out } = Ln, away = outLegs[outLegs.length - 1][1];
  const at = (legs, u) => along(legs, Math.max(0, Math.min(1, u)));
  // facing where it's going (a moment ahead along the path, level), or out along its arm when it's still
  const facing = (legs, u, T) => { const a = at(legs, u - 1 / T), b = at(legs, u + 1 / T), d = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) * 0.3]; return Math.hypot(d[0], d[1]) > 1.5 ? v3.norm(d) : [out[0], out[1], 0]; };
  const o = { thrust: 0.4, flash: 0, gear: false };
  if (t < v.t.app) {
    const u = (t - v.t.in) / T_DROP;
    Object.assign(o, { phase: 'in', p: drop, face: v3.norm([-drop[0], -drop[1], 0]), flash: Math.max(0, 1 - u * 3), thrust: 0.6 });
  } else if (t < v.t.pad) {
    const u = (t - v.t.app) / T_APP;
    Object.assign(o, { phase: 'approach', p: at(inLegs, u), face: u > Ln.turnAt ? Ln.face : facing(inLegs, u, T_APP), gear: u > 0.8 });
  } else if (t < v.t.out) {
    Object.assign(o, { phase: 'docked', p: sit, face: Ln.face, thrust: 0, gear: true });
  } else if (t < v.t.jump) {
    const u = (t - v.t.out) / T_OUT;
    // up off the pad, turning about over it to face out along its arm, then away and up
    const turn = u < 0.12 ? 0 : u < 0.3 ? ease((u - 0.12) / 0.18) : 1, side = [-out[1], out[0], 0];
    const f = u < 0.3 ? v3.norm(v3.add(v3.mul(Ln.face, Math.cos(turn * Math.PI)), v3.mul(side, Math.sin(turn * Math.PI)))) : facing(outLegs, u, T_OUT);
    Object.assign(o, { phase: 'out', p: at(outLegs, u), face: f, gear: u < 0.2, thrust: 0.4 + 0.5 * u });
  } else {
    const u = (t - v.t.jump) / T_JUMP;
    Object.assign(o, { phase: 'jump', p: away, face: v3.norm([away[0], away[1], away[2] * 0.4]), thrust: 1, flash: u > 0.6 ? (u - 0.6) / 0.4 : 0, charge: u });
  }
  o.up = [0, 0, 1];
  return o;
}

const STATUS = { in: 'dropping in', approach: (v) => `on approach, pad ${v.pad}`, docked: (v) => `docked, pad ${v.pad}`, out: () => 'departing', jump: () => 'jumping out' };
/**
 * The spire's traffic at t, in the world: as trafficAt's ({ ...visit, phase, p (km), f, r, u, thrust, flash,
 * status, gearDown, spire: true }). skip(v): visits to leave out (sent elsewhere: your pad, or one you fired on).
 */
export function spireTrafficAt(scene, sp, sysId, t, skip = () => false) {
  if (!sp) return [];
  const w = spireWorld(scene, sp), toW = (q) => v3.add(v3.add(v3.mul(w.f, q[0]), v3.mul(w.r, q[1])), v3.mul(w.u, q[2]));
  const out = [];
  for (const v of spireVisitsAt(sysId, t, sp)) {
    if (skip(v)) continue;
    const L = spireLegAt(v, t), f = v3.norm(toW(L.face)), r = v3.norm(v3.cross(f, toW(L.up))); // (right-handed, r = f × u, as craft.js's ortho: a hull's starboard on the right)
    const s = STATUS[L.phase];
    out.push({ ...v, phase: L.phase, p: v3.add(w.p, v3.mul(toW(L.p), 1 / 1000)), f, r, u: v3.cross(r, f), thrust: L.thrust, flash: L.flash, charge: L.charge, gearDown: L.gear, sc: false, spire: true, spireId: sp.id, host: sp.body.id, status: `${typeof s === 'function' ? s(v) : s} · ${sp.name}` });
  }
  return out;
}
