// The saucer's moving parts that follow no input directly (assets/models/SAUCER_HANDOVER.md, "New"): a cockpit's `spins` (the drive ring behind the seat, turning all the time), its `swings` (the dice, hanging
// from their points along the pull the cabin feels, on a spring) and a pilot's `holds` (the right hand leaving the wheel for the hand brake while drifting). Each is a little state stepped once a clock reading
// (the same frame drawn twice does not move it twice), from numbers the craft's physics already give; src/vehicles/cockpit.js makes the rig's steps of them, src/flight/occupants.js steps them.
//   spin   the angle grows by the rate (idle, rising to full with the throttle, boost while boosting, eased) times dt, but never by more than a part of the gap between two vanes in one frame, and the rate
//          never past RATE_MAX: the ring has nine vanes, so a step of half a gap (20 degrees) or more looks like a turn backward (1,200 degrees a second at 60 frames); the guard keeps it just under, at any frame rate
//   swing  a spring on the hanging direction toward the felt up (floats.js feltUp: gravity's up plus the acceleration over g), the lean kept within `max` degrees of straight down; with `follows: 'gravity'` toward gravity's up alone (the racer's level on the dash: it shows the craft's tilt, not the push of a corner)
//   hold   two phases a, b (0..1): the hand goes from its steering pose to `up` (a), then to `pulled` together with the lever (b), each over HOLD.time seconds, and back the same way; the blend is of quaternions
// Pure: no DOM.
import { turnMatrix } from './model.js';
import { feltUp, shortestTurn } from './floats.js';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (s) => { const k = clamp(s, 0, 1); return k * k * (3 - 2 * k); };
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The vanes of each spinning part (the export does not say): the drive ring has nine. */
export const VANES = { drive_ring: 9 };
/** How the spins and swings are held: no spin faster than RATE_MAX degrees a second, none a step of more than STEP_OF_GAP of the gap between two vanes (under half: past it a vane seems to go back), the rate eased toward its target at EASE (1/s); the swing's spring in substeps of SUBSTEP s. */
export const MOTION = { rateMax: 1190, stepOfGap: 0.49, ease: 5, substep: 0.008 };
/** How long the hand takes for each half of the way from the wheel to the lever (s), and back. */
export const HOLD = { time: 0.15 };

// ───────── the spins ─────────
/** The most a spin may turn in one frame (degrees) for its vanes: just under half the gap between two. */
export const stepCap = (name) => { const n = VANES[name]; return n ? (360 / n) * MOTION.stepOfGap : 360; };
/** A spin's target rate (deg/s) for the throttle (0..1) and the boost (the button or burning): idle to full by the throttle, boost's while boosting; held within 0..rateMax. */
export function spinTarget(sp, thr, boosting) {
  const d = sp.degreesPerSecond, r = boosting ? d.boost : d.idle + (d.full - d.idle) * clamp(thr || 0, 0, 1);
  return clamp(r, 0, MOTION.rateMax);
}

// ───────── the swings ─────────
const step2 = (u, v, target, K, h) => { for (let i = 0; i < 3; i++) { v[i] += (K[0] * (target[i] - u[i]) - K[1] * v[i]) * h; u[i] += v[i] * h; } };
/** A unit vector held within `max` degrees of straight up (z). */
function limitCone(u, maxDeg) {
  const c = clamp(u[2], -1, 1), a = Math.acos(c), lim = maxDeg * D2R;
  if (a <= lim) return u;
  const s = Math.hypot(u[0], u[1]) || 1, k = Math.sin(lim) / s;
  return [u[0] * k, u[1] * k, Math.cos(lim)];
}

/** A fresh state for a cockpit's spins and swings (its model's): everything at rest. */
export function newMotion(C) {
  const S = { t: -1, spins: {}, swings: {}, out: { spins: {}, swings: {} } };
  for (const sp of C.spins || []) S.spins[sp.name] = { rate: sp.degreesPerSecond.idle, ang: 0 };
  for (const sw of C.swings || []) S.swings[sw.name] = { u: [0, 0, 1], v: [0, 0, 0] };
  return S;
}
/**
 * One step of dt seconds. m: { thr (0..1), boosting (the boost burns or its button is down), cabin ({ up, acc, g }: gravity's up in the cabin, the acceleration, g; none: straight up) }. Returns S.out:
 * { spins: { name: { ang (deg, 0..360), rate (deg/s), step (deg turned in this step) } }, swings: { name: { u (the hanging direction's up, unit), ang (deg from straight down) } } }.
 */
export function stepMotion(S, C, dt, m) {
  dt = clamp(dt, 0, 0.1);
  for (const sp of C.spins || []) {
    const st = S.spins[sp.name], target = spinTarget(sp, m.thr, m.boosting);
    st.rate += (target - st.rate) * (1 - Math.exp(-MOTION.ease * dt));
    st.rate = clamp(st.rate, 0, MOTION.rateMax);
    const step = Math.min(st.rate * dt, stepCap(sp.name));
    st.ang = (st.ang + step) % 360;
    S.out.spins[sp.name] = { ang: st.ang, rate: st.rate, step };
  }
  const cab = m.cabin, pull = cab ? feltUp(unit(cab.up), cab.acc || [0, 0, 0], cab.g || 3.7) : [0, 0, 1];
  for (const sw of C.swings || []) {
    const st = S.swings[sw.name], target = limitCone(sw.follows === 'gravity' && cab ? unit(cab.up) : pull, sw.max), n = Math.max(1, Math.ceil(dt / MOTION.substep)), h = dt / n;
    for (let i = 0; i < n; i++) { step2(st.u, st.v, target, sw.spring, h); const l = len(st.u); st.u = [st.u[0] / l, st.u[1] / l, st.u[2] / l]; }
    st.u = limitCone(st.u, sw.max);
    S.out.swings[sw.name] = { u: st.u, ang: Math.acos(clamp(st.u[2], -1, 1)) / D2R };
  }
  return S.out;
}
/** The rig's steps for a motion state's output: 'sp:<name>' (a spin: { point, axis, ang, R, on }) and 'sw:<name>' (a swing: { point, ang, R, on }, the turn from straight down to the hanging direction about the part's point). */
export function motionSteps(C, out) {
  const steps = {};
  for (const sp of C.spins || []) {
    const o = out.spins[sp.name], ang = (o ? o.ang : 0) * D2R;
    steps[`sp:${sp.name}`] = { point: sp.point, axis: sp.axis, ang, R: turnMatrix(sp.axis, ang), on: Math.abs(ang) > 1e-4 };
  }
  for (const sw of C.swings || []) {
    const o = out.swings[sw.name], u = o ? o.u : [0, 0, 1], ang = o ? o.ang * D2R : 0;
    steps[`sw:${sw.name}`] = { point: sw.point, axis: [0, 0, 1], ang, R: shortestTurn([0, 0, 1], u), on: ang > 1e-4 };
  }
  return steps;
}

// ───────── the holds ─────────
/** A fresh state for a pilot's holds (a pilot's `holds`): each at the wheel (a, b = 0). */
export function newHolds(H) { const S = { t: -1, by: {} }; for (const name of Object.keys(H || {})) S.by[name] = { a: 0, b: 0 }; return S; }
/** One step of dt seconds: ctl: the controls (controlsOf), H: the pilot's holds. Rising: a (the hand to `up`), then b (to `pulled`); falling: b first, then a. Returns S.by ({ name: { a, b } }, raw 0..1: eased by holdBlend). */
export function stepHolds(S, H, dt, ctl) {
  dt = clamp(dt, 0, 0.1);
  for (const [name, h] of Object.entries(H || {})) {
    const st = S.by[name] || (S.by[name] = { a: 0, b: 0 }), want = (ctl[h.input] || 0) > 0.5, d = dt / HOLD.time;
    if (want) { if (st.a < 1) st.a = Math.min(1, st.a + d); else st.b = Math.min(1, st.b + d); }
    else if (st.b > 0) st.b = Math.max(0, st.b - d); else st.a = Math.max(0, st.a - d);
  }
  return S.by;
}
/** The eased weights of a hold's two phases: { a, b } (smoothstep of each). */
export const holdBlend = (st) => ({ a: smooth(st.a), b: smooth(st.b) });

// quaternions [w, x, y, z]. A turn of the game (axis, ang) is the coordinate rotation about the *negative* axis (model.js turnMatrix), so its quaternion has the axis negated: the composition of turns (one after the other) is then the plain
// product, and the way back negates the axis again.
const qOf = (axis, ang) => { const a = unit(axis), h = ang / 2, s = Math.sin(h); return [Math.cos(h), -a[0] * s, -a[1] * s, -a[2] * s]; };
const qMul = (b, a) => [b[0] * a[0] - b[1] * a[1] - b[2] * a[2] - b[3] * a[3], b[0] * a[1] + b[1] * a[0] + b[2] * a[3] - b[3] * a[2], b[0] * a[2] - b[1] * a[3] + b[2] * a[0] + b[3] * a[1], b[0] * a[3] + b[1] * a[2] - b[2] * a[1] + b[3] * a[0]];
const qNorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
/** Spherical interpolation along the short way, normalized: t 0 gives a, t 1 gives b exactly. */
export function qSlerp(a, b, t) {
  if (t <= 0) return qNorm(a);
  if (t >= 1) return qNorm(b);
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1; d *= s;
  let ka, kb;
  if (d > 0.9995) { ka = 1 - t; kb = t * s; } else { const w = Math.acos(clamp(d, -1, 1)), sw = Math.sin(w); ka = Math.sin((1 - t) * w) / sw; kb = (Math.sin(t * w) / sw) * s; }
  return qNorm([ka * a[0] + kb * b[0], ka * a[1] + kb * b[1], ka * a[2] + kb * b[2], ka * a[3] + kb * b[3]]);
}
/** A quaternion as the game's turn: { axis (unit), ang (rad, 0..pi) }; none (axis [0, 0, 1], 0) where it is no turn. */
export function turnOfQ(q) {
  q = qNorm(q);
  if (q[0] < 0) q = q.map((v) => -v);
  const s = Math.hypot(q[1], q[2], q[3]);
  if (s < 1e-9) return { axis: [0, 0, 1], ang: 0 };
  return { axis: [-q[1] / s, -q[2] / s, -q[3] / s], ang: 2 * Math.atan2(s, q[0]) };
}
/** The quaternion of a pose's turn { axis, deg } scaled by a weight, and of a list of them one after the other. */
export const poseQ = (t, w = 1) => qOf(t.axis, t.deg * D2R * w);
/**
 * The turns of a hold's bones for its two phases: each bone of H.bones from `steer` (the quaternion the steer poses give it: the list of its turns [{ axis, deg, w }], none = no turn) through the blend to `up` by a,
 * then to `pulled` by b (a, b the eased weights): [{ bone, axis, ang }], the turns that stand in the place of the bone's steer turns. At a = 0 it is the steer turn itself, at a = 1, b = 0 `up`, at a = b = 1 `pulled`.
 */
export function holdTurns(H, steer, a, b) {
  const out = [];
  for (const bone of H.bones) {
    let qs = [1, 0, 0, 0];
    for (const t of steer[bone] || []) qs = qMul(poseQ(t, t.w), qs);
    const q = qSlerp(qSlerp(qs, poseQ(H.up[bone]), a), poseQ(H.pulled[bone]), b), t = turnOfQ(q);
    out.push({ bone, axis: t.axis, ang: t.ang, q });
  }
  return out;
}
