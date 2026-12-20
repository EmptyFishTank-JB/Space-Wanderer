// The drum's solid, as polygons: the chamfered cube of world3d.js STATION (a cube 1800 m on a side, the four long edges chamfered into an octagon, then every
// rim edge chamfered back half its span into both faces). It is convex, so each face is a big square in its plane clipped by every other plane. Used by the
// hand-coded station mesh (the processor's, and the card's before the Blender model has loaded), by the tests that pin the shape, and by anything that wants
// the hull's faces. Pure: no DOM.
import { STATION, FACES } from './world3d.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The planes of the solid: { n (outward unit), d (offset: n . p <= d inside), kind: 'plate' | 'side' | 'chamfer', k (the side's index 0..7), front (the end) }. */
export function hullPlanes() {
  const { L, apothem, plate } = STATION, s = Math.SQRT1_2, out = [];
  for (const sx of [1, -1]) out.push({ n: [sx, 0, 0], d: L / 2, kind: 'plate', k: -1, front: sx > 0 });
  for (let k = 0; k < 8; k++) out.push({ n: [0, FACES[k][1], FACES[k][2]], d: apothem, kind: 'side', k, front: null });
  for (const sx of [1, -1]) for (let k = 0; k < 8; k++) out.push({ n: [sx * s, FACES[k][1] * s, FACES[k][2] * s], d: (apothem + plate) * s, kind: 'chamfer', k, front: sx > 0 });
  return out;
}

/** A polygon (3D points) clipped to n . p <= d. */
function clipPoly(poly, n, d) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = dot(n, p) - d, dq = dot(n, q) - d;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dq < 0 && dp > 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]); }
  }
  return out;
}

/** The faces of the solid: [{ kind, k, front, n, pts }] with the points wound so the Newell normal points out (26 faces: 2 plates, 8 sides, 16 chamfers). */
export function hullFaces() {
  const planes = hullPlanes(), BIG = 6000;
  return planes.map((pl, i) => {
    const a = Math.abs(pl.n[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0], u = norm(cross(pl.n, a)), v = cross(pl.n, u), c = [pl.n[0] * pl.d, pl.n[1] * pl.d, pl.n[2] * pl.d];
    const P = (x, y) => [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y];
    let pts = [P(-BIG, -BIG), P(BIG, -BIG), P(BIG, BIG), P(-BIG, BIG)]; // (u x v = n: counterclockwise seen from outside)
    planes.forEach((o, j) => { if (j !== i && pts.length) pts = clipPoly(pts, o.n, o.d); });
    return { kind: pl.kind, k: pl.k, front: pl.front, n: pl.n, pts };
  }).filter((f) => f.pts.length >= 3);
}

/** The area of a 3D polygon. */
export function areaOf(pts) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  return 0.5 * Math.hypot(nx, ny, nz);
}
