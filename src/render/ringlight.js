// A ring's light where it needs the profile (celestial.js ringProfile) as well as the numbers of scatter.js: the dust fraction at a
// radius, and the rings' shadow on their world's ball. render.js sphereFill uses these; gpu-rings-glsl.js has the same steps in GLSL.
import { ringProfile, ringletK, ringBandAt } from './celestial.js';
import { bandDust, dustOfK, ringShadowK } from './scatter.js';

/** The dust fraction x radii out in a ring (G: celestial.js ringGeom) where its opacity is k: the band's, else the generated ring's from its opacity. */
export const ringDustAt = (G, x, k) => (G.bands ? bandDust(ringBandAt(G, x)) : dustOfK(k));

/**
 * How much of the sun's light the rings stop at a point of the ball: n the point (a unit vector from the world's middle), Ld the
 * direction to the sun, A the rings' axis (world frame), pp how many radii a pixel spans there. 0 on the night side, where
 * the sun's ray (running through the ball) can't reach the sheet before it, and where it misses the sheet.
 */
export function ringShadowOn(G, nx, ny, nz, Ld, A, pp) {
  if (nx * Ld[0] + ny * Ld[1] + nz * Ld[2] <= 0) return 0;
  const aL = A[0] * Ld[0] + A[1] * Ld[1] + A[2] * Ld[2];
  if (aL === 0) return 0;
  const s = -(A[0] * nx + A[1] * ny + A[2] * nz) / aL;
  if (s <= 0) return 0;
  const rr = Math.hypot(nx + Ld[0] * s, ny + Ld[1] * s, nz + Ld[2] * s);
  if (!(rr > G.inner && rr < G.outer)) return 0;
  const mu = Math.abs(aL), p = pp / Math.max(0.1, mu);
  const k = ringProfile(G, rr, p) * ringletK(G, rr, p);
  return k > 0 ? ringShadowK(k, ringDustAt(G, rr, k), mu) : 0;
}
