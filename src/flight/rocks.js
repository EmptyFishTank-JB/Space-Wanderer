// The rocks on the ground: boulders and stones as faceted lumps, each its own shape from where it stands (its cell's seed). One
// description serves both the picture (render.js detail(): its facets, shaded and tinted one by one) and the touch (world3d.js
// boulderTop(): the height of the very same facets under a wheel or a foot), so what the rover climbs is what is drawn.
// A rock is a ring of N feet sunk a little into the ground, a ring of shoulders above them and a crown: 3N facets near, and N
// facets (feet to crown) from afar, the same crown and feet. Local meters: x east, y north, z up. Pure: no DOM.
import { hash } from '../render/gfx.js';

/** How far off (m) a rock is drawn with its shoulders, for a boulder and a stone; beyond that, the cone of its feet and crown. */
export const ROCK_NEAR = { boulder: 90, stone: 22 };

/**
 * The rock of one cell: { s0 (its foot's size, m), N, verts: [[x, y, z] ...] (N feet, N shoulders, the crown), hi: [[a, b, c] ...] (3N facets), lo: [[a, b, c] ...] (N),
 * tint: [r, g, b] multipliers (a few percent either way, one for each facet of hi, then one for each of lo), reach (m: its widest foot) }.
 * kind: 'boulder' or 'stone'; i, j the cell; seed the world's.
 */
export function rockOf(kind, i, j, seed) {
  const h1 = hash(i, j, seed + 13), h2 = hash(i, j, seed + 14), h3 = hash(i, j, seed + 15), H = (k) => hash(i, j, seed + 300 + k);
  const s0 = kind === 'boulder' ? 2 + h1 * h1 * 9 : 0.2 + h1 * 0.6;
  // how tall (a third to three quarters as high as it is wide: some slabs, some knuckles), how long (one way or the other), how sharp (the jitter)
  const peak = s0 * (0.3 + h2 * 0.45), elong = 0.68 + H(0) * 0.7, rough = 0.16 + H(1) * 0.36, yaw = h3 * Math.PI * 2;
  const N = kind === 'boulder' ? 5 + Math.floor(H(2) * 4) : 5, ca = Math.cos(yaw), sa = Math.sin(yaw);
  const verts = [], put = (x, y, z) => { const sx = x * Math.sqrt(elong), sy = y / Math.sqrt(elong); verts.push([sx * ca - sy * sa, sx * sa + sy * ca, z]); };
  let reach = 0;
  const feet = [], shoulders = [];
  for (let k = 0; k < N; k++) {
    // the angles jittered, but each kept in its own sector (so the ring doesn't fold over itself)
    const a = ((k + 0.5 + (H(10 + k) - 0.5) * 0.7 * Math.min(1, rough * 2.5)) / N) * Math.PI * 2;
    const rf = s0 * (1 - rough + 2 * rough * H(20 + k)), rm = rf * (0.5 + 0.2 * H(30 + k));
    feet.push([Math.cos(a) * rf, Math.sin(a) * rf, -s0 * 0.15]);
    shoulders.push([Math.cos(a) * rm, Math.sin(a) * rm, peak * (0.55 + 0.35 * H(40 + k))]);
  }
  for (const f of feet) put(f[0], f[1], f[2]);
  for (const m of shoulders) put(m[0], m[1], m[2]);
  put((H(50) - 0.5) * s0 * 0.3, (H(51) - 0.5) * s0 * 0.3, peak);
  for (let k = 0; k < N; k++) reach = Math.max(reach, Math.hypot(verts[k][0], verts[k][1]));
  const hi = [], lo = [], top = 2 * N;
  for (let k = 0; k < N; k++) {
    const k1 = (k + 1) % N;
    hi.push([k, k1, N + k1], [k, N + k1, N + k], [N + k, N + k1, top]);
    lo.push([k, k1, top]);
  }
  const tint = [];
  for (let f = 0; f < hi.length + lo.length; f++) { const v = hash(f, i, seed + 77) - 0.5, w = hash(i, f, seed + 78) - 0.5; tint.push([1 + v * 0.28 + w * 0.08, 1 + v * 0.28, 1 + v * 0.28 - w * 0.1]); }
  return { s0, N, verts, hi, lo, tint, reach, peak };
}

/** Height (m) of a rock's facets over the ground at local (x, y) m: the highest of those over it; 0 where there's none or they're under the ground. */
export function rockHeight(rock, x, y) {
  if (x * x + y * y > rock.reach * rock.reach) return 0;
  const V = rock.verts;
  let z = 0;
  for (const [a, b, c] of rock.hi) {
    const A = V[a], B = V[b], C = V[c];
    const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d, v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d, w = 1 - u - v;
    if (u < 0 || v < 0 || w < 0) continue;
    z = Math.max(z, u * A[2] + v * B[2] + w * C[2]);
  }
  return z;
}

/**
 * The facet height (m) over the rock's own tangent plane at local (x, y) m: the highest facet there, even a negative one (a foot sunk under that plane); -Infinity where
 * no facet stands. The one place the facets are read at a point, for the touch (rockHeight's unclamped form; world3d.js rockSurfaceKm).
 */
export function rockFacetZ(rock, x, y) {
  if (x * x + y * y > rock.reach * rock.reach) return -Infinity;
  const V = rock.verts;
  let z = -Infinity;
  for (const [a, b, c] of rock.hi) {
    const A = V[a], B = V[b], C = V[c];
    const d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / d, v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / d, w = 1 - u - v;
    if (u < 0 || v < 0 || w < 0) continue;
    z = Math.max(z, u * A[2] + v * B[2] + w * C[2]);
  }
  return z;
}

/**
 * The tangent frame a rock stands in at the unit direction nn, for a body whose spin axis is axis: east = axis x nn, north = nn x east (unit vectors, plain arrays).
 * Where that cross product degenerates (nn on the axis: the pole itself) a fixed fallback axis stands in, so the frame is defined everywhere. The picture and the touch both
 * take their frame from here (world3d.js rockFrame), so the same rock is the same way round to both.
 */
export function tangentFrame(axis, nn) {
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let e = cr(axis, nn), l = Math.hypot(e[0], e[1], e[2]);
  if (l < 1e-9) { // (the pole: the fixed axis least along nn)
    const fb = Math.abs(nn[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    e = cr(fb, nn); l = Math.hypot(e[0], e[1], e[2]);
  }
  e = [e[0] / l, e[1] / l, e[2] / l];
  return { east: e, north: cr(nn, e) };
}
