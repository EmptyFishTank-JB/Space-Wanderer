// The system's traffic: other ships coming and going at the station. Every
// couple of minutes a ship drops out of hyperspace somewhere out in the
// system, supercruises in, drops a few km off the slot, flies it (turning
// with the station, the way you have to) and sets down on a pad. It stays a
// while, lifts off, turns about in the hangar, flies back out through the slot,
// charges and is gone. Each visit is a pure function of the session's time,
// so there's nothing to step and nothing to save, and the pads are shared out
// so no two ships (and not you) are given the same one at once. Pure: no DOM.
import { v3, stationFrame, fromStation, PADS, PARKED, GUEST, sizeOf } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';

export const CLASSES = [
  { id: 'mule', name: 'Mule', role: 'hauler', len: 118, wid: 44, hgt: 26, tint: [150, 120, 96] },
  { id: 'wren', name: 'Wren', role: 'courier', len: 44, wid: 22, hgt: 10, tint: [96, 130, 160] },
  { id: 'heron', name: 'Heron', role: 'liner', len: 150, wid: 36, hgt: 24, tint: [200, 200, 190] },
  { id: 'barrow', name: 'Barrow', role: 'miner', len: 86, wid: 46, hgt: 22, tint: [170, 150, 90] },
  { id: 'tern', name: 'Tern', role: 'patrol', len: 62, wid: 34, hgt: 14, tint: [110, 120, 140] },
  // the shipyard's own, flown by others
  { id: 'kestrel', name: 'Kestrel', role: 'patrol', len: 38, wid: 34, hgt: 12, tint: [92, 96, 106] },
  { id: 'courser', name: 'Courser', role: 'courier', len: 28, wid: 38, hgt: 9, tint: [196, 188, 164] },
  { id: 'linnet', name: 'Linnet', role: 'courier', len: 18, wid: 17, hgt: 5, tint: [176, 156, 100] },
  { id: 'latchwing', name: 'Latchwing', role: 'salvage', len: 17, wid: 10, hgt: 6, tint: [198, 190, 164] },
];
const ADJ = ['Quiet', 'Second', 'Patient', 'Late', 'Small', 'Lucky', 'Long', 'Bright', 'Honest', 'Far', 'Slow', 'Brave', 'Gray', 'Kind', 'Last', 'Steady', 'Wandering', 'Early'];
const NOUN = ['Ledger', 'Thought', 'Harvest', 'Margin', 'Kettle', 'Promise', 'Errand', 'Compass', 'Lantern', 'Anchor', 'Sparrow', 'Ration', 'Harbor', 'Orchard', 'Verdict', 'Bargain', 'Remedy', 'Tide'];
export const SLOT_S = 150; // a new visit every two and a half minutes
const POOL = PADS.filter((p) => !PARKED.includes(p.n) && !GUEST.includes(p.n)).map((p) => p.n); // traffic's pads; yours are kept clear
/** The traffic's pads for each size of ship: the ones it fits, of its own size first (a small ship on a large pad only when it must). */
const POOL_FOR = Object.fromEntries(['S', 'M', 'L'].map((sz) => [sz, POOL.filter((n) => PADS.find((p) => p.n === n).size === sz)]));
// a visit's legs (s): in by supercruise, the approach to the pad, the stay, out to the drop point, the charge, away
const T_SC = 55, T_APP = 150, T_OUT = 80, T_CH = 5, T_AWAY = 25;
const STAY = [70, 130];
const DROP_M = 6000; // the drop point, out along the station's axis (m)

const ease = (u) => u * u * (3 - 2 * u);
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mod = (a, n) => ((a % n) + n) % n;
/** Along a path of [time fraction, point] legs, easing into and out of each. */
function along(legs, u) {
  for (let i = 1; i < legs.length; i++) {
    const [u0, p0] = legs[i - 1], [u1, p1] = legs[i];
    if (u <= u1) return lerp(p0, p1, ease(Math.max(0, (u - u0) / (u1 - u0))));
  }
  return legs[legs.length - 1][1].slice();
}

/** The k-th visit to a system's station: who, which pad, and when each leg starts. */
export function visit(sysId, k) {
  const h = strHash(`${sysId}:visit:${k}`);
  const cls = CLASSES[Math.floor(hash(h, 2) * CLASSES.length)];
  const name = `${ADJ[Math.floor(hash(h, 4) * ADJ.length)]} ${NOUN[Math.floor(hash(h, 5) * NOUN.length)]}`;
  const A = k * SLOT_S + hash(h, 1) * 30;
  const stay = STAY[0] + hash(h, 3) * (STAY[1] - STAY[0]);
  const t = { in: A, app: A + T_SC, pad: A + T_SC + T_APP };
  t.out = t.pad + stay; t.charge = t.out + T_OUT; t.away = t.charge + T_CH; t.gone = t.away + T_AWAY;
  const az = hash(h, 6) * Math.PI * 2, el = (hash(h, 7) - 0.5) * 0.6, az2 = hash(h, 8) * Math.PI * 2, el2 = (hash(h, 9) - 0.5) * 0.6;
  return {
    k, id: `npc:${k}`, cls, name, callsign: `${cls.name.toUpperCase().slice(0, 2)}-${100 + Math.floor(hash(h, 10) * 900)}`, pad: (POOL_FOR[sizeOf(cls.len, cls.wid)] || POOL)[mod(k, (POOL_FOR[sizeOf(cls.len, cls.wid)] || POOL).length)], t,
    from: [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], fromKm: 3e5 + hash(h, 11) * 2.5e6,
    to: [Math.cos(el2) * Math.cos(az2), Math.cos(el2) * Math.sin(az2), Math.sin(el2)], toKm: 2e6,
  };
}

/** The visits under way at session time t. */
export function visitsAt(sysId, t) {
  const out = [];
  const span = T_SC + T_APP + STAY[1] + T_OUT + T_CH + T_AWAY + 30;
  for (let k = Math.floor((t - span) / SLOT_S); k <= Math.floor(t / SLOT_S); k++) {
    const v = visit(sysId, k);
    if (t >= v.t.in && t < v.t.gone) out.push(v);
  }
  return out;
}

/** Pads that traffic is on, or will be on within `ahead` seconds. */
export function padsBusy(sysId, t, ahead = 420) {
  const busy = new Set();
  for (let k = Math.floor((t - 800) / SLOT_S); k <= Math.floor((t + ahead) / SLOT_S); k++) {
    const v = visit(sysId, k);
    if (v.t.app < t + ahead && v.t.charge > t) busy.add(v.pad);
  }
  return [...busy];
}

/**
 * Where each visiting ship is at session time t, in the world: { ...visit,
 * phase ('in' | 'approach' | 'docked' | 'out' | 'charging' | 'away'), p (km),
 * f, r, u, thrust (0..1), sc (in supercruise), flash (a jump's flash, 0..1), status }.
 */
export function trafficAt(scene, t) {
  const st = scene.station;
  if (!st) return [];
  const fr = stationFrame(st, t), host = scene.byId[st.host];
  const W = (q) => fromStation(fr, q);
  const Wd = (d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]));
  const drop = W([DROP_M, 0, 0]);
  const out = [];
  for (const v of visitsAt(scene.sys.id, t)) {
    // the pad, whichever face of the hangar it's on: sitting on it, and hovering 120 m off it, along its up
    const pad = PADS.find((p) => p.n === v.pad), U = pad.up, off = (h) => v3.add(pad.c, v3.mul(U, h));
    const sit = off(v.cls.hgt / 2 + 2), hover = off(120);
    const o = { ...v, sc: false, flash: 0, thrust: 0.4 };
    let local = null, face = [-1, 0, 0], up = [0, 0, 1];
    const tilt = (k) => v3.norm(v3.add(v3.mul([0, 0, 1], 1 - k), v3.mul(U, k))); // rolling from the slot's up to the pad's
    if (t < v.t.app) {
      // in from hyperspace: far out, then down the well toward the station, fast and then slower and slower
      const u = (t - v.t.in) / T_SC, a = Math.log(v.fromKm / 6), f = (Math.exp(-a * u) - Math.exp(-a)) / (1 - Math.exp(-a));
      o.phase = 'in'; o.sc = true; o.flash = u < 0.06 ? 1 - u / 0.06 : 0;
      o.p = v3.add(drop, v3.mul(v.from, v.fromKm * f));
      const b = basis(v3.mul(v.from, -1), fr.u); Object.assign(o, b);
      o.status = `inbound to ${st.name}`;
    } else if (t < v.t.pad) {
      const u = (t - v.t.app) / T_APP;
      o.phase = 'approach';
      local = along([[0, [DROP_M, 0, 0]], [0.45, [900, 0, 0]], [0.62, [380, 0, 0]], [0.85, hover], [1, sit]], u);
      up = tilt(ease(Math.max(0, Math.min(1, (u - 0.62) / 0.23))));
      o.status = `on approach, pad ${v.pad}`;
    } else if (t < v.t.out) {
      o.phase = 'docked'; o.thrust = 0; local = sit; up = U;
      o.status = `docked, pad ${v.pad}`;
    } else if (t < v.t.charge) {
      const u = (t - v.t.out) / T_OUT;
      o.phase = 'out';
      local = along([[0, sit], [0.14, hover], [0.3, hover], [0.55, [380, 0, 0]], [0.7, [900, 0, 0]], [1, [DROP_M, 0, 0]]], u);
      // turning about over its pad (round the pad's up) before heading out, and rolling back to the slot's up
      const yaw = u < 0.14 ? 0 : u < 0.3 ? ease((u - 0.14) / 0.16) * Math.PI : Math.PI, side = v3.cross(U, [-1, 0, 0]);
      face = v3.add(v3.mul([-1, 0, 0], Math.cos(yaw)), v3.mul(side, Math.sin(yaw)));
      up = tilt(1 - ease(Math.max(0, Math.min(1, (u - 0.3) / 0.25))));
      o.status = 'departing';
    } else if (t < v.t.away) {
      o.phase = 'charging'; o.thrust = 0.2; local = [DROP_M, 0, 0]; face = [1, 0, 0];
      o.charge = (t - v.t.charge) / T_CH;
      o.status = 'charging its frame-shift drive';
    } else {
      const u = (t - v.t.away) / T_AWAY, a = 9, g = (Math.exp(a * u) - 1) / (Math.exp(a) - 1);
      o.phase = 'away'; o.sc = true; o.flash = u > 0.92 ? (u - 0.92) / 0.08 : 0; o.thrust = 1;
      o.p = v3.add(drop, v3.mul(v.to, v.toKm * g));
      Object.assign(o, basis(v.to, fr.u));
      o.status = 'outbound';
    }
    if (local) { o.p = W(local); Object.assign(o, basis(Wd(face), Wd(up))); }
    o.host = host.id;
    out.push(o);
  }
  return out;
}

function basis(f, up) {
  f = v3.norm(f);
  let r = v3.cross(f, up); // (right-handed, r = f × u, as craft.js's ortho: a hull's starboard is on the right, not mirrored)
  if (v3.len(r) < 1e-6) r = v3.cross(f, [0, 0, 1]);
  r = v3.norm(r);
  return { f, r, u: v3.cross(r, f) };
}

export { T_SC, T_APP };

// ───────── ships in supercruise, on their own errands ─────────
const ERRANDS = { hauler: 'hauling freight', courier: 'running mail', liner: 'carrying passengers', miner: 'out to the belts', patrol: 'on patrol', salvage: 'out after salvage' };
const LEG_S = 420; // each ship's leg: a trip of a few minutes, then a wait before the next
/**
 * The ships crossing the system in supercruise at mission time mt: each slot flies legs between the
 * system's places (the station, the settlement, the worlds, the arrival point out from the star), slow at
 * either end, and drops out between them. A pure function of time. Each: { id, name, cls, role, errand,
 * from, to (names), p (km), dir, speed (km/s) }.
 */
export function supercruiseAt(scene, mt, sysId) {
  const places = [];
  for (const st of scene.stations || (scene.station ? [scene.station] : [])) places.push({ name: st.name, p: st.c, off: 4000 });
  for (const b of scene.bases || []) { const w = scene.byId[b.bodyId]; if (w) places.push({ name: b.name, p: w.c, off: w.R * 1.2 }); }
  for (const b of scene.bodies) if (b.kind !== 'star' && b.R > 500) places.push({ name: b.name, p: b.c, off: b.R * 1.6 });
  places.push({ name: 'the arrival point', p: v3.mul(v3.norm(scene.bodies[1] ? scene.bodies[1].c : [1, 0, 0]), scene.star.R * 8), off: 0 });
  if (places.length < 2) return [];
  const n = scene.station ? 9 : 3, out = [];
  for (let k = 0; k < n; k++) {
    const hk = strHash(`${sysId}:sc:${k}`), clock = mt + hash(hk, 1) * LEG_S, leg = Math.floor(clock / LEG_S), tau = clock - leg * LEG_S;
    const h = strHash(`${sysId}:sc:${k}:${leg}`);
    const ia = Math.floor(hash(h, 1) * places.length);
    let ib = Math.floor(hash(h, 2) * (places.length - 1)); if (ib >= ia) ib++;
    const A0 = places[ia], B0 = places[ib];
    // just off each end: out of the well, where a ship drops in or out
    const dAB = v3.norm(v3.sub(B0.p, A0.p)), A = v3.add(A0.p, v3.mul(dAB, A0.off)), B = v3.sub(B0.p, v3.mul(dAB, B0.off));
    const D = v3.len(v3.sub(B, A)), T = Math.max(60, Math.min(LEG_S - 60, 60 + 45 * Math.log10(Math.max(1e4, D) / 1e4))), t0 = 25;
    if (tau < t0 || tau > t0 + T) continue; // in normal space at either end
    const u = (tau - t0) / T, s = u * u * (3 - 2 * u), ds = (6 * u * (1 - u)) / T;
    const cls = CLASSES[Math.floor(hash(h, 3) * CLASSES.length)];
    out.push({
      id: `sc:${k}:${leg}`, name: `${ADJ[Math.floor(hash(hk, 4) * ADJ.length)]} ${NOUN[Math.floor(hash(hk, 5) * NOUN.length)]}`, cls, role: cls.role,
      errand: ERRANDS[cls.role] || 'on business', from: A0.name, to: B0.name, p: v3.add(A, v3.mul(v3.sub(B, A), s)), dir: dAB, speed: D * ds,
    });
  }
  return out;
}
