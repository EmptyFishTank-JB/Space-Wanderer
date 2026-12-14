// The flight camera's lag: it follows the ship's turning a little behind, and catches up. The chase camera lags
// noticeably (a swing of a few degrees in a hard turn, caught up in a few tenths of a second); the cockpit's view only
// a hair, like the head's own inertia. Pure: the caller hands in the ship's frame each frame and gets the lagged frame
// back; only the camera's orientation lags, never the ship's (aim, guns, picking and the cockpit's geometry keep the
// ship's true frame; what is projected for drawing goes through the camera that draws the world).
//
// The lag is an angle e (a rotation vector, the lagged frame's way round to the ship's) that decays with the time
// constant tau while the ship's turning adds to it: e' = w - e / tau, solved exactly over each frame for the turn the
// ship made in it (a steady turn of w settles at e = w * tau). So the same turn lags the same at 30 or at 144 frames
// a second. The angle is capped (a fast spin never loses the ship); a view switch, a jump or a teleport snaps.
import { v3 } from './world3d.js';

export const LAG_LEVELS = [0, 1, 2]; // OFF, LOW, MEDIUM (the camLag row of src/render/graphics.js)
export const LAG_NAMES = ['OFF', 'LOW', 'MEDIUM'];
/** LOW's time constants (s) and caps (radians), by view; MEDIUM is LAG_SCALE[2] times both. */
export const LAG = {
  chase: { tau: 0.1, cap: (7 * Math.PI) / 180 },
  cockpit: { tau: 0.04, cap: (1.75 * Math.PI) / 180 },
};
export const LAG_SCALE = [0, 1, 1.6];
/** A longer gap than this between two frames (s) is a cut (a pause, a map, a jump): the camera snaps. */
export const LAG_GAP = 0.5;

// ── quaternions [w, x, y, z], just enough ──
const qmul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
const qconj = (a) => [a[0], -a[1], -a[2], -a[3]];
/** The rotation of a proper (right-handed) basis whose columns are x, y, z. */
function qFromBasis(x, y, z) {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [s / 4, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(m21 - m12) / s, s / 4, (m01 + m10) / s, (m02 + m20) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m02 - m20) / s, (m01 + m10) / s, s / 4, (m12 + m21) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, s / 4]; }
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}
/** A quaternion's rotation vector (axis times angle, the short way round). */
function rotvec(q) {
  if (q[0] < 0) q = q.map((v) => -v);
  const s = Math.hypot(q[1], q[2], q[3]);
  if (s < 1e-12) return [0, 0, 0];
  const a = 2 * Math.atan2(s, q[0]);
  return [(q[1] / s) * a, (q[2] / s) * a, (q[3] / s) * a];
}
/** The rotation of a rotation vector, as a quaternion. */
function qExp(v) {
  const a = Math.hypot(...v);
  if (a < 1e-12) return [1, v[0] / 2, v[1] / 2, v[2] / 2];
  const h = a / 2, s = Math.sin(h) / a;
  return [Math.cos(h), v[0] * s, v[1] * s, v[2] * s];
}
/** A vector turned about a rotation vector (Rodrigues). */
function turn(p, v) {
  const a = Math.hypot(...v);
  if (a < 1e-12) return p;
  const k = [v[0] / a, v[1] / a, v[2] / a], c = Math.cos(a), s = Math.sin(a), d = v3.dot(k, p) * (1 - c), x = v3.cross(k, p);
  return [p[0] * c + x[0] * s + k[0] * d, p[1] * c + x[1] * s + k[1] * d, p[2] * c + x[2] * s + k[2] * d];
}
// (the frame is right-handed in the game's own sense: r = f × u, so (f, u, r) is a proper rotation's columns)
const qOf = (fr) => qFromBasis(fr.f, fr.u, fr.r);

/** The lag state for one camera: a new one snaps to the first frame it sees. */
export function newLag() { return { e: [0, 0, 0], q: null, key: null, t: 0 }; }

/**
 * One frame of lag. lag: the state (newLag); fr: the ship's frame { f, r, u } (unit, right-handed); dt: the frame's
 * time (s); view: 'chase' or 'cockpit'; level: 0 (OFF), 1 (LOW) or 2 (MEDIUM); key: anything that, changed, makes
 * the camera snap (the view, the craft, the frame it is in, ...). Returns the camera's frame { f, r, u }, which is fr
 * itself (the same object) when the lag is off or has snapped, and its lag angle in radians as .lag on the state.
 */
export function stepLag(lag, fr, dt, view, level, key = null) {
  const set = LAG[view], k = LAG_SCALE[level] || 0;
  const q = qOf(fr);
  const snap = !set || !k || lag.q === null || lag.key !== key || !(dt >= 0) || dt > LAG_GAP;
  if (snap) { lag.q = q; lag.key = key; lag.e = [0, 0, 0]; lag.lag = 0; return fr; }
  lag.key = key;
  if (dt === 0) return lag.lag > 1e-9 ? lagged(lag, fr) : fr; // (no time passed: held where it was)
  const tau = set.tau * k, cap = set.cap * k;
  const step = rotvec(qmul(q, qconj(lag.q))); // (the turn the ship made since the last frame)
  const w = step.map((v) => (v / dt) * tau), x = Math.exp(-dt / tau);
  let e = lag.e.map((v, i) => w[i] + (v - w[i]) * x); // (the error before, and the turn's, decayed over the frame, exactly for a steady turn)
  const m = Math.hypot(...e);
  if (m > cap) e = e.map((v) => (v * cap) / m);
  lag.e = e; lag.q = q; lag.lag = Math.min(m, cap);
  return lag.lag > 1e-9 ? lagged(lag, fr) : fr;
}
/** The ship's frame turned back by the lag angle: where the camera looks. */
function lagged(lag, fr) {
  const v = lag.e.map((x) => -x);
  const f = v3.norm(turn(fr.f, v)), u0 = turn(fr.u, v), u = v3.norm(v3.sub(u0, v3.mul(f, v3.dot(u0, f))));
  return { f, r: v3.cross(f, u), u }; // (squared up again: r = f × u, whatever the rounding)
}
export const _q = { qOf, qExp, rotvec }; // (for the tests)
