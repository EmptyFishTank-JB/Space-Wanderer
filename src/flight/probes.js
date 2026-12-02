// Surface mapping probes, after Elite's detailed surface scanner: from near a world you've resolved, fire probes at it
// down the nose; each one lands where its line meets the ground and maps the ground round it (a cap of the sphere).
// Spread them out over the face of it you fire at (what of it you could see when you began: from farther off, more of
// it): once most of that is covered (MAPPED), it's mapped. A world needs more probes the bigger it is;
// map it with no more than that and it's an efficient map. Pure.
import { v3 } from './world3d.js';

/** How many probes a world of radius R (km) takes, well spread: 3 for a small moon, up to 12 for a giant. */
export const probesFor = (R) => Math.max(3, Math.min(12, Math.round(3 + Math.log2(Math.max(1, R / 1500)) * 1.6)));
/** How near a world you must be to fire at it (km from its middle): four of its radii and a little. */
export const probeRange = (R) => R * 4 + 800;
/** How fast a probe flies (km/s), to reach the ground in a few seconds whatever the distance. */
export const probeSpeed = (dist) => Math.max(3, dist / 2.5);
/** The share of the world covered to call it mapped. */
export const MAPPED = 0.85;

// a fixed spread of points over a sphere (a Fibonacci lattice), for measuring what's covered
const LATTICE = (() => { const n = 400, out = [], g = Math.PI * (3 - Math.sqrt(5)); for (let i = 0; i < n; i++) { const z = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - z * z), a = g * i; out.push([r * Math.cos(a), r * Math.sin(a), z]); } return out; })();
/**
 * The angular radius of each probe's cap (rad) for a world needing n, the face you fire at reaching faceCos (the cosine
 * of its own angular radius: 0 a hemisphere): n caps cover that face about 1.6 times over.
 */
export const capAngle = (n, faceCos = 0) => Math.acos(1 - (1.6 * (1 - faceCos)) / n);
/** The face you can see of a world of radius R from d off its middle: the cosine of its angular radius over the sphere (R/d). */
export const faceOf = (R, d) => Math.min(0.95, Math.max(0, R / d));
/**
 * The share covered (by caps round the impacts: unit directions from its middle, in its own frame) of the face toward
 * `view` (the same frame), out to faceCos; with no view, of the whole sphere.
 */
export function coverage(impacts, n, view = null, faceCos = 0) {
  if (!impacts.length) return 0;
  const c = Math.cos(capAngle(n, view ? faceCos : -1 + 1e-9));
  let hit = 0, all = 0;
  for (const q of LATTICE) {
    if (view && q[0] * view[0] + q[1] * view[1] + q[2] * view[2] < faceCos) continue;
    all++;
    if (impacts.some((d) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2] >= c)) hit++;
  }
  return all ? hit / all : 0;
}
/**
 * Where a line meets a sphere: from p going d (unit), against a sphere at c of radius R; the first point of contact, or
 * null if it misses (or the sphere's behind).
 */
export function hitSphere(p, d, c, R) {
  const m = v3.sub(p, c), b = v3.dot(m, d), q = v3.dot(m, m) - R * R;
  if (q > 0 && b > 0) return null;
  const disc = b * b - q;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t < 0 ? null : v3.add(p, v3.mul(d, t));
}
