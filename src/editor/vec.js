// The editor's math: 3-vectors as [x, y, z], quaternions as [x, y, z, w], 4×4 matrices as 16 numbers in column
// order (m[col * 4 + row], as WebGL takes them). A design's frame is right-handed, as a CAD program's: meters, +X
// east (a ship's fore), +Y north (its port side), +Z up; the export turns Y over for the game's ships (+Y
// starboard). A positive angle turns by the right-hand rule (about +Z, east toward north). Pure: no DOM.

export const DEG = Math.PI / 180;

// ───── vectors ─────
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mulv = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
export const addScaled = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const neg = (a) => [-a[0], -a[1], -a[2]];
export function norm(a) { const l = len(a); return l > 1e-300 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; }
export const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
export const AXIS_INDEX = { x: 0, y: 1, z: 2 };
/** Any unit vector square to a (for building a frame round it). */
export function perpendicular(a) {
  const n = norm(a), h = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return norm(cross(n, h));
}
/** A number with the float noise below a nanometer taken off (0.30000000000000004 → 0.3); not a rounding to a step. */
export const tidy = (v, q = 1e9) => { const r = Math.round(v * q) / q; return r === 0 ? 0 : r; };
export const tidyv = (a, q) => a.map((v) => tidy(v, q));

// ───── quaternions [x, y, z, w] ─────
export const qIdentity = () => [0, 0, 0, 1];
export function qAxisAngle(axis, rad) {
  const n = norm(axis), s = Math.sin(rad / 2);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(rad / 2)];
}
/** a·b: b's turn, then a's. */
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export const qConj = (q) => [-q[0], -q[1], -q[2], q[3]];
export function qNorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  // one sign for the same turn (w ≥ 0), so saved designs don't flip between the two spellings
  const s = q[3] < 0 ? -1 / l : 1 / l;
  return [q[0] * s, q[1] * s, q[2] * s, q[3] * s];
}
export function qRotate(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
/** The turn from three angles (radians) about X, then Y, then Z, each about the fixed axes (q = qz·qy·qx). */
export function qFromEuler([ax, ay, az]) {
  return qNorm(qMul(qAxisAngle([0, 0, 1], az), qMul(qAxisAngle([0, 1, 0], ay), qAxisAngle([1, 0, 0], ax))));
}
/** The three angles (radians) of a turn, as qFromEuler takes them; at ±90° about Y the X angle takes it all. */
export function qToEuler(q) {
  const m = m3FromQuat(q); // rows: m[r][c]
  const sy = -m[2][0];
  if (Math.abs(sy) > 0.9999999) {
    const ay = Math.sign(sy) * Math.PI / 2;
    return [Math.atan2(-m[1][2], m[1][1]), ay, 0];
  }
  return [Math.atan2(m[2][1], m[2][2]), Math.asin(Math.max(-1, Math.min(1, sy))), Math.atan2(m[1][0], m[0][0])];
}
function m3FromQuat(q) {
  const [x, y, z, w] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}
/** The turn of an orthonormal, right-handed set of columns (c0, c1, c2). */
export function qFromBasis(c0, c1, c2) {
  const m00 = c0[0], m10 = c0[1], m20 = c0[2], m01 = c1[0], m11 = c1[1], m21 = c1[2], m02 = c2[0], m12 = c2[1], m22 = c2[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  return qNorm(q);
}
/** The turn taking frame (d1, u1) onto frame (d2, u2): each a direction and an up square to it. */
export function qFromFrames(d1, u1, d2, u2) {
  const a = frame(d1, u1), b = frame(d2, u2);
  // R = B·Aᵀ, built column by column
  const col = (k) => [0, 1, 2].map((r) => a[0][k] * b[0][r] + a[1][k] * b[1][r] + a[2][k] * b[2][r]);
  return qFromBasis(col(0), col(1), col(2));
}
function frame(d, u) {
  const x = norm(d), z0 = sub(u, scale(x, dot(u, x)));
  const z = len(z0) > 1e-9 ? norm(z0) : perpendicular(x);
  return [x, cross(z, x), z];
}

// ───── 4×4 matrices, column order ─────
export const m4Identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const m4Translation = (t) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
/** Position, turn and scale: T·R·S. */
export function m4Compose(t, q, s) {
  const r = m3FromQuat(q);
  return [
    r[0][0] * s[0], r[1][0] * s[0], r[2][0] * s[0], 0,
    r[0][1] * s[1], r[1][1] * s[1], r[2][1] * s[1], 0,
    r[0][2] * s[2], r[1][2] * s[2], r[2][2] * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
export const m4FromQuat = (q) => m4Compose([0, 0, 0], q, [1, 1, 1]);
export const m4Scale = (s) => [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
export function m4Mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
/** An affine matrix's inverse (the last row 0 0 0 1). */
export function m4Invert(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-300) throw new Error('the matrix has no inverse (a zero scale)');
  const k = 1 / det;
  const r = [
    A * k, B * k, C * k,
    -(b * i - c * h) * k, (a * i - c * g) * k, -(a * h - b * g) * k,
    (b * f - c * e) * k, -(a * f - c * d) * k, (a * e - b * d) * k,
  ]; // rows of the inverse 3×3 laid out [r00 r10 r20 r01 r11 r21 r02 r12 r22] (column order)
  const t = [m[12], m[13], m[14]];
  const o = [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1];
  o[12] = -(o[0] * t[0] + o[4] * t[1] + o[8] * t[2]);
  o[13] = -(o[1] * t[0] + o[5] * t[1] + o[9] * t[2]);
  o[14] = -(o[2] * t[0] + o[6] * t[1] + o[10] * t[2]);
  return o;
}
export const m4Point = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const m4Dir = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
];
export const m4Column = (m, k) => [m[k * 4], m[k * 4 + 1], m[k * 4 + 2]];
export const m4Det = (m) => dot(m4Column(m, 0), cross(m4Column(m, 1), m4Column(m, 2)));
/** A normal's direction under m (the inverse transpose), unit length. */
export function m4Normal(m, n) {
  const c0 = m4Column(m, 0), c1 = m4Column(m, 1), c2 = m4Column(m, 2);
  const r = [cross(c1, c2), cross(c2, c0), cross(c0, c1)]; // columns of the cofactor matrix
  return norm([r[0][0] * n[0] + r[1][0] * n[1] + r[2][0] * n[2], r[0][1] * n[0] + r[1][1] * n[1] + r[2][1] * n[2], r[0][2] * n[0] + r[1][2] * n[1] + r[2][2] * n[2]].map((v) => v * Math.sign(m4Det(m) || 1)));
}
/**
 * Position, turn and scale back out of T·R·S. A mirror (a negative determinant) is put on one scale axis: `flipAxis`
 * (0, 1, 2) when given, else the axis that was negative in `prevScale`, else X. Shear (from a parent scaled unevenly
 * and turned) can't be held by T·R·S: the turn is then the nearest one.
 */
export function m4Decompose(m, { flipAxis = null, prevScale = null } = {}) {
  let c = [m4Column(m, 0), m4Column(m, 1), m4Column(m, 2)];
  const s = c.map(len);
  if (m4Det(m) < 0) {
    let k = flipAxis;
    if (k === null && prevScale) { const negs = [0, 1, 2].filter((i) => prevScale[i] < 0); if (negs.length === 1 || negs.length === 3) k = negs[0]; }
    if (k === null) k = 0;
    s[k] = -s[k];
  }
  c = c.map((v, i) => scale(v, 1 / (s[i] || 1)));
  // Gram-Schmidt: the nearest proper turn when the columns lean
  const x = norm(c[0]), y = norm(sub(c[1], scale(x, dot(c[1], x)))), z = cross(x, y);
  return { position: [m[12], m[13], m[14]], rotation: qFromBasis(x, y, z), scale: s };
}
/** A turn by `q` about the point `p`: Tr(p)·R·Tr(−p). */
export const m4RotateAbout = (q, p) => m4Mul(m4Translation(p), m4Mul(m4FromQuat(q), m4Translation(neg(p))));
