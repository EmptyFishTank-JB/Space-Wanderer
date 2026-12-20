// The waypoint beacon: a surveyor's marker post set on the ground at a surface waypoint (src/flight/waypoint.js), with a
// column of light standing off its lantern. Polygons in the model's own frame (meters, z up from the foot of the post),
// the same shape as models.js's meshes: { pts, n (outward), c, kind: 'ext' | 'lamp', tag }. Built detailed (a bolted
// footing with a chamfer, an eight-sided housing with panel seams, vents and a service hatch, a ribbed mast with collars,
// three gusset fins, a lantern with a pulsing lens ring, a cap and an antenna whip) though the game draws it in the
// pixel style; the light column is two crossed strips of 'lamp' that glow. Pure: no DOM.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mean = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);

/** The beacon's amber, its lamp, and the post's paint. */
export const BEACON_C = [255, 206, 84], POST_C = [178, 170, 150], DARK_C = [58, 60, 66], SEAM_C = [96, 96, 100], STRIPE_C = [214, 120, 40];
/** How tall the column of light stands (m), and how high the lantern is (m). */
export const COLUMN_M = 140, LANTERN_Z = 7.2;

/** A polygon with its normal turned away from `from` (a point inside it). */
function poly(out, pts, c, kind = 'ext', from = [0, 0, 0], tag) {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (dot(n, sub(mean(pts), from)) < 0) n = n.map((v) => -v);
  out.push(tag ? { pts, n, c, kind, tag } : { pts, n, c, kind });
}
/** A ring of n points at radius r, height z (turned by a0). */
const ring = (n, r, z, a0 = 0) => Array.from({ length: n }, (_, k) => { const a = a0 + (k / n) * Math.PI * 2; return [r * Math.cos(a), r * Math.sin(a), z]; });

/** A frustum between two rings of the same count, sides only (caps by `caps`), colored by `col(k)`. */
function frustum(out, lo, hi, col, caps = true, from = null) {
  const n = lo.length, mid = from || [0, 0, (lo[0][2] + hi[0][2]) / 2];
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; poly(out, [lo[k], lo[j], hi[j], hi[k]], typeof col === 'function' ? col(k) : col, 'ext', mid); }
  if (caps) { poly(out, hi.slice(), typeof col === 'function' ? col(0) : col, 'ext', mid); poly(out, lo.slice().reverse(), DARK_C, 'ext', mid); }
}

let cache = null;
/** The beacon's mesh (kept). */
export function wpBeaconMesh() {
  if (cache) return cache;
  const out = [];
  // the footing: a chamfered octagon, bolted down
  const f0 = ring(8, 1.9, -0.4, Math.PI / 8), f1 = ring(8, 1.9, 0.2, Math.PI / 8), f2 = ring(8, 1.55, 0.42, Math.PI / 8);
  frustum(out, f0, f1, DARK_C, false); frustum(out, f1, f2, SEAM_C, true);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, bx = 1.68 * Math.cos(a), by = 1.68 * Math.sin(a), s = 0.11; poly(out, [[bx - s, by - s, 0.45], [bx + s, by - s, 0.45], [bx + s, by + s, 0.45], [bx - s, by + s, 0.45]], [120, 120, 126], 'ext', [bx, by, 0]); } // (the bolt heads)
  // the housing: an eight-sided drum, tapering, in two bands with a seam between them
  const z0 = 0.42, zs = 1.05, z1 = 2.1, h0 = ring(8, 1.1, z0), h1 = ring(8, 1.0, zs), h2 = ring(8, 0.82, z1);
  frustum(out, h0, h1, (k) => (k % 2 ? POST_C : [190, 182, 160]), false); frustum(out, h1, h2, (k) => (k % 2 ? [170, 162, 142] : POST_C), true);
  // a hazard stripe round the lower band, a service hatch, and louvered vents (the panel lines)
  for (let k = 0; k < 8; k += 2) { const a0 = ((k + 0.1) / 8) * Math.PI * 2, a1 = ((k + 0.9) / 8) * Math.PI * 2, r = 1.108; poly(out, [[r * Math.cos(a0), r * Math.sin(a0), z0 + 0.1], [r * Math.cos(a1), r * Math.sin(a1), z0 + 0.1], [r * Math.cos(a1), r * Math.sin(a1), z0 + 0.3], [r * Math.cos(a0), r * Math.sin(a0), z0 + 0.3]], STRIPE_C, 'ext', [0, 0, z0]); }
  { const a0 = (1.15 / 8) * Math.PI * 2, a1 = (1.85 / 8) * Math.PI * 2, r = 1.04; poly(out, [[r * Math.cos(a0), r * Math.sin(a0), 0.7], [r * Math.cos(a1), r * Math.sin(a1), 0.7], [r * Math.cos(a1), r * Math.sin(a1), 1.45], [r * Math.cos(a0), r * Math.sin(a0), 1.45]], DARK_C, 'ext', [0, 0, 1]); }
  for (const kv of [3, 5, 7]) for (let v = 0; v < 4; v++) { const a0 = ((kv + 0.2) / 8) * Math.PI * 2, a1 = ((kv + 0.8) / 8) * Math.PI * 2, r = 1.03 - v * 0.004, z = 1.2 + v * 0.14; poly(out, [[r * Math.cos(a0), r * Math.sin(a0), z], [r * Math.cos(a1), r * Math.sin(a1), z], [r * Math.cos(a1), r * Math.sin(a1), z + 0.07], [r * Math.cos(a0), r * Math.sin(a0), z + 0.07]], SEAM_C, 'ext', [0, 0, z]); }
  // three gusset fins from the housing's shoulder up the mast
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4, c = Math.cos(a), s = Math.sin(a), t = [-s, c, 0];
    const P = (r, z, w) => [r * c + t[0] * w, r * s + t[1] * w, z];
    for (const w of [0.04, -0.04]) poly(out, [P(0.8, z1, w), P(0.2, z1, w), P(0.2, z1 + 1.6, w)], POST_C, 'ext', [0, 0, z1 + 0.5]);
  }
  // the mast: a six-sided column with collars, up to the lantern
  const m0 = ring(6, 0.2, z1), m1 = ring(6, 0.2, LANTERN_Z - 0.5);
  frustum(out, m0, m1, (k) => (k % 2 ? [150, 146, 134] : [196, 190, 170]), false, [0, 0, 4]);
  for (const z of [2.9, 4.1, 5.3, 6.4]) frustum(out, ring(6, 0.3, z), ring(6, 0.3, z + 0.13), SEAM_C, true, [0, 0, z]);
  // a stripe of paint on the mast between the collars
  for (const z of [3.3, 4.7]) frustum(out, ring(6, 0.205, z), ring(6, 0.205, z + 0.36), STRIPE_C, false, [0, 0, z]);
  // the lantern: a base plate, the lens ring (lit, pulsing), a cap and an antenna whip
  const l0 = ring(8, 0.5, LANTERN_Z - 0.5, Math.PI / 8), l1 = ring(8, 0.5, LANTERN_Z + 0.5, Math.PI / 8);
  frustum(out, ring(8, 0.62, LANTERN_Z - 0.6, Math.PI / 8), ring(8, 0.62, LANTERN_Z - 0.46, Math.PI / 8), DARK_C, true, [0, 0, LANTERN_Z]);
  for (let k = 0; k < 8; k++) { const j = (k + 1) % 8; poly(out, [l0[k], l0[j], l1[j], l1[k]], BEACON_C, 'lamp', [0, 0, LANTERN_Z], 'beacon'); }
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8, r = 0.52; poly(out, [[r * Math.cos(a) - 0.02, r * Math.sin(a) - 0.02, LANTERN_Z - 0.5], [r * Math.cos(a) + 0.02, r * Math.sin(a) + 0.02, LANTERN_Z - 0.5], [r * Math.cos(a) + 0.02, r * Math.sin(a) + 0.02, LANTERN_Z + 0.5], [r * Math.cos(a) - 0.02, r * Math.sin(a) - 0.02, LANTERN_Z + 0.5]], DARK_C, 'ext', [0, 0, LANTERN_Z]); } // (the lens frame's ribs)
  frustum(out, ring(8, 0.62, LANTERN_Z + 0.5, Math.PI / 8), ring(8, 0.12, LANTERN_Z + 0.98, Math.PI / 8), POST_C, true, [0, 0, LANTERN_Z + 0.5]);
  poly(out, [[-0.015, 0, LANTERN_Z + 0.98], [0.015, 0, LANTERN_Z + 0.98], [0.01, 0, LANTERN_Z + 3.4], [-0.01, 0, LANTERN_Z + 3.4]], DARK_C, 'ext', [1, 0, LANTERN_Z + 2]);
  poly(out, [[0, -0.015, LANTERN_Z + 0.98], [0, 0.015, LANTERN_Z + 0.98], [0, 0.01, LANTERN_Z + 3.4], [0, -0.01, LANTERN_Z + 3.4]], DARK_C, 'ext', [0, 1, LANTERN_Z + 2]);
  poly(out, [[-0.07, -0.07, LANTERN_Z + 3.4], [0.07, -0.07, LANTERN_Z + 3.4], [0.07, 0.07, LANTERN_Z + 3.4], [-0.07, 0.07, LANTERN_Z + 3.4]], [255, 80, 70], 'lamp', [0, 0, LANTERN_Z + 3], 'nav'); // (a red tip light)
  // the column of light: two crossed strips from the lantern, widening as they rise (drawn from both sides, so n is null)
  const z2 = LANTERN_Z + 1, z3 = z2 + COLUMN_M;
  for (const [ax, ay] of [[1, 0], [0, 1]]) {
    out.push({ pts: [[-ax * 0.8, -ay * 0.8, z2], [ax * 0.8, ay * 0.8, z2], [ax * 3.2, ay * 3.2, z3], [-ax * 3.2, -ay * 3.2, z3]], n: null, c: BEACON_C, kind: 'lamp', tag: 'glow' });
  }
  cache = out;
  return out;
}
/** Beacons stand up in the world within this of the craft (km, over the ground). */
export const BEACON_RANGE_KM = 8;
