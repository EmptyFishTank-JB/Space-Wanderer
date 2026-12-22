// The system's traffic: other ships coming and going at the station. Each visit is one ship that drops out of
// hyperspace somewhere out in the system, gravity-cruises in, drops a few km off the slot, flies it (turning with the
// station, the way you have to) and sets down on its pad. It stays a few minutes, lifts off, turns about in the
// hangar, flies back out through the slot, charges and is gone. Who is on which of the forty pads, and when, is the
// pad board's (padboard.js): every pad has its own schedule, a pure function of the station and the time, so there's
// nothing to step and nothing to save, no two ships share a pad, and the pads you're cleared for are yours. Pure: no DOM.
import { v3, stationFrame, fromStation, PADS, STATION } from './world3d.js';
import { hash, strHash } from '../render/gfx.js';
import { visitLift } from './bays.js';
import { CLASSES, ADJ, NOUN, SLOT, T_SC, T_APP, T_OUT, T_CH, T_AWAY, DEFAULT_LOAD, visitOn, visitsAt as boardVisits, busyPads, padKey, padLoadOf, padTime } from './padboard.js';

export { CLASSES };
export const SLOT_S = SLOT; // each pad has a slot this long: at most one visit in it
const DROP_M = 6000; // the drop point, out along the station's axis (m)
const XF = STATION.L / 2 + 350, XT = STATION.hangar.x[1] - 20; // (the way in: 350 m out in front of the slot, and just inside the hangar's front wall; as it was for the old drum's 900 and 380)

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

/** The k-th visit to a station (key: its system's id, as the board keys it; k = slot * 40 + pad - 1; load: its pad load, 1 = every slot has a ship). */
export function visit(key, k, load = 1) { const n = PADS.length; return visitOn(key, load, (((k % n) + n) % n) + 1, Math.floor(k / n)); }

/** The visits under way at board time T (held: pads the player has, which no visitor takes). */
export const visitsAt = (key, T, load = DEFAULT_LOAD, held = null) => boardVisits(key, load, T, held);

/** Pads that traffic is on, or will be on within `ahead` seconds. */
export const padsBusy = (key, T, ahead = 240, load = DEFAULT_LOAD, held = null) => busyPads(key, load, T, ahead, held);

/**
 * Where each visiting ship is at session time t, in the world: { ...visit,
 * phase ('in' | 'approach' | 'docked' | 'out' | 'charging' | 'away'), p (km),
 * f, r, u, thrust (0..1), sc (in gravitational cruise), flash (a jump's flash, 0..1), status }.
 */
export function trafficAt(scene, t, held = null) {
  const st = scene.station;
  if (!st) return [];
  const fr = stationFrame(st, t), host = scene.byId[st.host];
  const W = (q) => fromStation(fr, q);
  const Wd = (d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, d[1])), v3.mul(fr.u, d[2]));
  const drop = W([DROP_M, 0, 0]);
  const out = [];
  const T = padTime(scene, t); // (the board's clock: mission time, so a loaded game finds the same ships on the same pads)
  for (const v of boardVisits(padKey(scene, st), padLoadOf(st), T, held)) {
    // the pad, whichever face of the hangar it's on: sitting on it, and hovering 120 m off it, along its up
    const pad = PADS.find((p) => p.n === v.pad), U = pad.up, off = (h) => v3.add(pad.c, v3.mul(U, h));
    const sit = off(v.cls.hgt / 2 + 2), hover = off(120);
    const o = { ...v, sc: false, flash: 0, thrust: 0.4, lift: visitLift(v, T, pad.size) }; // (its pad's lift, bays.js: down in its bay for most of the stay)
    let local = null, face = [-1, 0, 0], up = [0, 0, 1];
    const tilt = (k) => v3.norm(v3.add(v3.mul([0, 0, 1], 1 - k), v3.mul(U, k))); // rolling from the slot's up to the pad's
    if (T < v.t.app) {
      // in from hyperspace: far out, then down the well toward the station, fast and then slower and slower
      const u = (T - v.t.in) / T_SC, a = Math.log(v.fromKm / 6), f = (Math.exp(-a * u) - Math.exp(-a)) / (1 - Math.exp(-a));
      o.phase = 'in'; o.sc = true; o.flash = u < 0.06 ? 1 - u / 0.06 : 0;
      o.p = v3.add(drop, v3.mul(v.from, v.fromKm * f));
      const b = basis(v3.mul(v.from, -1), fr.u); Object.assign(o, b);
      o.status = `inbound to ${st.name}`;
    } else if (T < v.t.pad) {
      const u = (T - v.t.app) / T_APP;
      o.phase = 'approach';
      local = along([[0, [DROP_M, 0, 0]], [0.45, [XF, 0, 0]], [0.62, [XT, 0, 0]], [0.85, hover], [1, sit]], u);
      up = tilt(ease(Math.max(0, Math.min(1, (u - 0.62) / 0.23))));
      o.status = `on approach, pad ${v.pad}`;
    } else if (T < v.t.out) {
      o.phase = 'docked'; o.thrust = 0; local = off(v.cls.hgt / 2 + 2 - o.lift.depth); up = U;
      o.status = `docked, pad ${v.pad}`;
    } else if (T < v.t.charge) {
      const u = (T - v.t.out) / T_OUT;
      o.phase = 'out';
      local = along([[0, sit], [0.14, hover], [0.3, hover], [0.55, [XT, 0, 0]], [0.7, [XF, 0, 0]], [1, [DROP_M, 0, 0]]], u);
      // turning about over its pad (round the pad's up) before heading out, and rolling back to the slot's up
      const yaw = u < 0.14 ? 0 : u < 0.3 ? ease((u - 0.14) / 0.16) * Math.PI : Math.PI, side = v3.cross(U, [-1, 0, 0]);
      face = v3.add(v3.mul([-1, 0, 0], Math.cos(yaw)), v3.mul(side, Math.sin(yaw)));
      up = tilt(1 - ease(Math.max(0, Math.min(1, (u - 0.3) / 0.25))));
      o.status = 'departing';
    } else if (T < v.t.away) {
      o.phase = 'charging'; o.thrust = 0.2; local = [DROP_M, 0, 0]; face = [1, 0, 0];
      o.charge = (T - v.t.charge) / T_CH;
      o.status = 'charging its warp drive';
    } else {
      const u = (T - v.t.away) / T_AWAY, a = 9, g = (Math.exp(a * u) - 1) / (Math.exp(a) - 1);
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

// ───────── ships in gravitational cruise, on their own errands ─────────
const ERRANDS = { hauler: 'hauling freight', courier: 'running mail', liner: 'carrying passengers', miner: 'out to the belts', patrol: 'on patrol', salvage: 'out after salvage' };
const LEG_S = 420; // each ship's leg: a trip of a few minutes, then a wait before the next
/**
 * The ships crossing the system in gravitational cruise at mission time mt: each slot flies legs between the
 * system's places (the station, the settlement, the worlds, the arrival point out from the star), slow at
 * either end, and drops out between them. A pure function of time. Each: { id, name, cls, role, errand,
 * from, to (names), p (km), dir, speed (km/s) }.
 */
export function gravityCruiseAt(scene, mt, sysId) {
  const places = [];
  for (const st of scene.stations || (scene.station ? [scene.station] : [])) if (!st.frontier) places.push({ name: st.name, p: st.c, off: 4000 });
  for (const b of scene.bases || []) { const w = scene.byId[b.bodyId]; if (w) places.push({ name: b.name, p: w.c, off: w.R * 1.2 }); }
  for (const b of scene.bodies) if (b.kind !== 'star' && b.R > 500 && !(b.b && b.b.noPorts)) places.push({ name: b.name, p: b.c, off: b.R * 1.6 });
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
