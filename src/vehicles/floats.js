// The things that float in the orb's cabin (assets/models/ORB_HANDOVER.md, "Things that float"): the coffee mug on its gimbal (fork, ring, mug, and the coffee in it), the level (a ring and a globe),
// the compass card, and the garden's ball. Each follows gravity as the cabin feels it:
//   mug      up = normalize(gravity's up + acceleration / g), in the cabin ([fore, starboard, up]); the mug leans after it through a spring and the coffee after the mug's lean through another
//            (floats.mug.springs: [stiffness, damping] each); fork, ring and plate angles are the handover's own formulas
//   level    true gravity only: gyro_ring = atan2(-up[1], up[2]), gyro_globe = asin(up[0])
//   compass  the card turns by the heading, growing as the nose goes to starboard (the star is north)
//   garden   a ball afloat: each frame it takes the shortest turn from the last (eased) up to the new one, so it comes round gently and never flips
// This file works out the angles from the numbers the craft's physics give (gravity's up, the acceleration, g, the heading) and hands them back as the steps a cockpit rig poses with (src/vehicles/cockpit.js):
// { point, axis, ang, R } to turn a point about `point` by R. Pure: no DOM.
import { turnMatrix, turned, turnAbout } from './model.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mulM = (A, B) => { const o = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return o; };
const transposeM = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The handover's `turn(p, link, deg)`: turnAbout with degrees. */
export const turnDeg = (p, link, deg) => turnAbout(p, link, deg * D2R);

/** How the floats ease: the mug's fork may turn at most this many degrees a second (7 degrees a frame at 24 a second), and keeps its old angle where up is within VERTICAL degrees of straight up or down. */
export const FLOAT = { forkRate: 168, vertical: 8, substep: 0.008 };

/**
 * The cabin's up as the handover has it: gravity's up plus the acceleration over g, as a unit vector. gUp: gravity's up in the cabin (unit); acc: the craft's acceleration in the cabin ([fore, starboard, up], m/s^2); g: m/s^2.
 */
export function feltUp(gUp, acc, g) {
  const k = 1 / Math.max(0.1, g);
  return unit([gUp[0] + acc[0] * k, gUp[1] + acc[1] * k, gUp[2] + acc[2] * k]);
}

/**
 * The mug's three angles (deg) for an up (the handover's formulas): w = atan2(dot(n, up), dot(m, up)); fork = w + 180 * round((fork_before - w) / 180) (the old fork is kept where up is within VERTICAL degrees of straight up or down); then
 * z = up turned about the vertical by -fork, plate = asin(dot(z, k)), q = z - k * dot(z, k), ring = atan2(dot(q, h), q[2]). vectors: floats.mug.vectors { k, h, m, n }. Returns { fork, ring, plate } in degrees.
 */
export function mugAngles(vectors, up, forkBefore = 0) {
  const { k, h, m, n } = vectors;
  const w = Math.atan2(dot(n, up), dot(m, up)) * R2D;
  let fork = w + 180 * Math.round((forkBefore - w) / 180);
  if (Math.hypot(up[0], up[1]) < Math.sin(FLOAT.vertical * D2R)) fork = forkBefore; // (straight up or down: the turn about the vertical means nothing, keep the old one)
  const z = turnAbout(up, { point: [0, 0, 0], axis: [0, 0, 1] }, -fork * D2R), plate = Math.asin(clamp(dot(z, k), -1, 1)), kz = dot(z, k), q = [z[0] - k[0] * kz, z[1] - k[1] * kz, z[2] - k[2] * kz];
  const ring = Math.atan2(dot(q, h), q[2]);
  return { fork, ring: ring * R2D, plate: plate * R2D };
}

/** The level's two angles (rad) for gravity's up alone: gyro_ring = atan2(-up[1], up[2]), gyro_globe = asin(up[0]). */
export const levelAngles = (up) => ({ ring: Math.atan2(-up[1], up[2]), globe: Math.asin(clamp(up[0], -1, 1)) });

/** The compass card's turn (deg) for a heading (rad): it grows as the nose goes to starboard. The star is north: its bearing from the nose, toward starboard, is b, and the heading is -b. sun: the star's direction in the cabin. */
export const headingOf = (sun) => Math.atan2(-sun[1], sun[0]);

/**
 * The rotation matrix (row-major, as turnMatrix) that carries one unit vector to another by the shortest turn, in the game's own turning (turnMatrix mirrors the export's axes: a turn about axis a is the
 * coordinate rotation about -a).
 */
export function shortestTurn(a, b) {
  const c = clamp(dot(a, b), -1, 1);
  let ax = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const s = len(ax);
  if (s < 1e-9) {
    if (c > 0) return IDENT.slice();
    // (exactly opposite: half a turn about anything across it)
    const t = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; ax = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]];
    return turnMatrix(unit(ax).map((v) => -v), Math.PI);
  }
  return turnMatrix(ax.map((v) => -v / s), Math.atan2(s, c));
}

/** Which way a turn about an axis moves +z, found once from turnMatrix itself (so the coffee's two angles are signed as the game's turning has them). */
const SIGN = (axis, comp) => Math.sign(turned(turnMatrix(axis, 0.1), [0, 0, 1])[comp]) || 1;

/** A fresh state for a craft's floats (a cockpit model's `floats`): everything at rest, the garden's ball as modeled. */
export function newFloats(F) {
  return {
    F, ready: false, up: [0, 0, 1], um: [0, 0, 1], vm: [0, 0, 0], uc: [0, 0, 1], vc: [0, 0, 0], fork: 0, Q: IDENT.slice(), gUpE: [0, 0, 1], heading: 0, t: -1,
    out: { fork: 0, ring: 0, plate: 0, coffee: [0, 0], ringL: 0, globe: 0, compass: 0, garden: IDENT.slice() },
  };
}

const step2 = (u, v, target, K, h) => {
  // (a spring on a vector: acceleration k * (target - u) - c * v, in the substep h)
  for (let i = 0; i < 3; i++) { v[i] += (K[0] * (target[i] - u[i]) - K[1] * v[i]) * h; u[i] += v[i] * h; }
};

/**
 * One step of dt seconds. cabin: { up (gravity's up in the cabin, unit), acc (the craft's acceleration in the cabin, m/s^2), g (m/s^2), sun (the star's direction in the cabin, unit; optional) }. Returns the state's `out`:
 * { fork, ring, plate (deg), coffee: [first, second] (deg), ringL, globe (rad: the level), compass (deg), garden (matrix) }.
 */
export function stepFloats(S, dt, cabin) {
  const F = S.F, V = F.mug.vectors, gUp = unit(cabin.up), up = feltUp(gUp, cabin.acc || [0, 0, 0], cabin.g || 3.7);
  dt = clamp(dt, 0, 0.1);
  if (!S.ready) { S.ready = true; S.um = up.slice(); S.uc = up.slice(); S.gUpE = gUp.slice(); const a = mugAngles(V, up, 0); S.fork = a.fork; }
  // the mug's lean after the felt pull, the coffee's after the mug's (two springs, each in small substeps: the coffee's is stiff)
  const n = Math.max(1, Math.ceil(dt / FLOAT.substep)), h = dt / n, [km, cm] = F.mug.springs.mug, [kc, cc] = F.mug.springs.coffee;
  for (let i = 0; i < n; i++) {
    step2(S.um, S.vm, up, [km, cm], h); const l = len(S.um); S.um = [S.um[0] / l, S.um[1] / l, S.um[2] / l];
    step2(S.uc, S.vc, S.um, [kc, cc], h); const l2 = len(S.uc); S.uc = [S.uc[0] / l2, S.uc[1] / l2, S.uc[2] / l2];
  }
  // the mug: the handover's formulas on the sprung up; the fork no faster than its rate
  const a = mugAngles(V, S.um, S.fork);
  const dF = a.fork - S.fork, lim = FLOAT.forkRate * dt;
  S.fork += Math.abs(dF) > lim ? Math.sign(dF) * lim : dF;
  // (the angles for the fork as it now is: ring and plate from the up turned back by the fork the mug actually has)
  const z = turnAbout(S.um, { point: [0, 0, 0], axis: [0, 0, 1] }, -S.fork * D2R), plate = Math.asin(clamp(dot(z, V.k), -1, 1)), kz = dot(z, V.k), q = [z[0] - V.k[0] * kz, z[1] - V.k[1] * kz, z[2] - V.k[2] * kz], ring = Math.atan2(dot(q, V.h), q[2]) * R2D;
  // the coffee, in the mug's own frame: its up there is the sprung coffee up turned back by the mug's turns; two small angles, at most `max` degrees
  const Rf = turnMatrix([0, 0, 1], S.fork * D2R), Rr = turnMatrix(V.k, ring * D2R), Rp = turnMatrix(V.m, plate * D2R), Mx = mulM(Rf, mulM(Rr, Rp)), loc = turned(transposeM(Mx), S.uc);
  const ch = F.mug.chain.find((c) => c.name === 'coffee'), max = ch ? ch.max : 11;
  const sx = SIGN(ch.axes[0], 0), sy = SIGN(ch.axes[1], 1);
  const c1 = clamp(sx * Math.atan2(loc[0], loc[2]) * R2D, -max, max), c2 = clamp(sy * Math.asin(clamp(loc[1], -1, 1)) * R2D, -max, max);
  // the level (true gravity), the compass, the garden's ball (the up eased, then the shortest turn from the last up to the new one added each frame)
  const lv = levelAngles(gUp);
  const k = 1 - Math.exp(-F.garden.rate * dt), next = unit([S.gUpE[0] + (gUp[0] - S.gUpE[0]) * k, S.gUpE[1] + (gUp[1] - S.gUpE[1]) * k, S.gUpE[2] + (gUp[2] - S.gUpE[2]) * k]);
  S.Q = mulM(shortestTurn(S.gUpE, next), S.Q); S.gUpE = next;
  if (cabin.sun) S.heading = headingOf(cabin.sun);
  S.out = { fork: S.fork, ring, plate, coffee: [c1, c2], ringL: lv.ring, globe: lv.globe, compass: S.heading * R2D, garden: S.Q };
  return S.out;
}

/**
 * The cockpit rig's steps for a floats state, by step name ('fl:mug_fork', ...): { point, axis, ang (rad), R, on }. A step is `on` when it turns at all.
 */
export function floatSteps(F, out) {
  const steps = {}, link = (name, axisKey, ang) => { const l = F.mug.chain.find((c) => c.name === name) || F.level.chain.find((c) => c.name === name) || F.compass.chain.find((c) => c.name === name); const axis = axisKey || l.axis; steps[`fl:${name}`] = { point: l.point, axis, ang, R: turnMatrix(axis, ang), on: Math.abs(ang) > 1e-5 }; };
  link('mug_fork', null, out.fork * D2R); link('mug_ring', null, out.ring * D2R); link('mug', null, out.plate * D2R);
  const cof = F.mug.chain.find((c) => c.name === 'coffee');
  steps['fl:coffee_a'] = { point: cof.point, axis: cof.axes[0], ang: out.coffee[0] * D2R, R: turnMatrix(cof.axes[0], out.coffee[0] * D2R), on: Math.abs(out.coffee[0]) > 1e-3 };
  steps['fl:coffee_b'] = { point: cof.point, axis: cof.axes[1], ang: out.coffee[1] * D2R, R: turnMatrix(cof.axes[1], out.coffee[1] * D2R), on: Math.abs(out.coffee[1]) > 1e-3 };
  link('gyro_ring', null, out.ringL); link('gyro_globe', null, out.globe); link('gyro_compass', null, out.compass * D2R);
  steps['fl:garden'] = { point: F.garden.point, axis: [0, 0, 1], ang: 1, R: out.garden, on: out.garden.some((v, i) => Math.abs(v - IDENT[i]) > 1e-5) };
  return steps;
}

/**
 * What the cabin feels from a craft's physics, a step at a time (S: the session's own state object): gravity's up in the craft's axes and its acceleration in them, the velocity differenced from one clock reading to the
 * next (the same reading twice gives the same answer) and smoothed. o: { up (the local vertical), vel (the craft's velocity, m/s), f, r, u (its axes), all in one frame; dt, t (the clock, s), g }. Returns { up, acc, g } for stepFloats.
 */
export function feltFrame(S, o) {
  if (S.t === o.t && S.cab) return S.cab;
  const dt = Math.max(1e-3, Math.min(0.1, o.dt));
  if (!S.a) S.a = [0, 0, 0];
  if (S.vel) { const k = 1 - Math.exp(-12 * dt); for (let i = 0; i < 3; i++) S.a[i] += ((o.vel[i] - S.vel[i]) / dt - S.a[i]) * k; }
  S.vel = o.vel.slice(); S.t = o.t;
  const inCab = (v) => [dot(v, o.f), dot(v, o.r), dot(v, o.u)];
  S.cab = { up: unit(inCab(o.up)), acc: inCab(S.a), g: o.g };
  return S.cab;
}
