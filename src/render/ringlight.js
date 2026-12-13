// A ring's light where it needs the profile (celestial.js ringProfile) as well as the numbers of scatter.js: the dust fraction at a
// radius, and the rings' shadow on their world's ball. render.js sphereFill uses these; gpu-rings-glsl.js has the same steps in GLSL.
import { ringProfile, ringletK, ringBandAt } from './celestial.js';
import { bandDust, dustOfK, ringShadowK, RING } from './scatter.js';

/** The dust fraction x radii out in a ring (G: celestial.js ringGeom) where its opacity is k: the band's, else the generated ring's from its opacity. */
export const ringDustAt = (G, x, k) => (G.bands ? bandDust(ringBandAt(G, x)) : dustOfK(k));

/**
 * How much of the sun's light the rings stop at a point of the ball: n the point (a unit vector from the world's middle), Ld the
 * direction to the sun, A the rings' axis (world frame), pp how many radii a pixel spans there. 0 on the night side, where
 * the sun's ray (running through the ball) can't reach the sheet before it, and where it misses the sheet. One ray: ringShadowSoft
 * is what the pictures use (the same ray over the pixel and the star's disc, eased out at the terminator).
 */
export function ringShadowOn(G, nx, ny, nz, Ld, A, pp) {
  if (nx * Ld[0] + ny * Ld[1] + nz * Ld[2] <= 0) return 0;
  return ringShadowRay(G, nx, ny, nz, Ld, A, pp);
}
/** ringShadowOn without the night side's cut: the ray from the point to the sheet, the opacity where it crosses (0 where it misses, or the sheet is behind the point). */
export function ringShadowRay(G, nx, ny, nz, Ld, A, pp) {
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

// ───────── the shadow, soft ─────────
/** The taps over a pixel and the star's disc (the same in gpu-rings-glsl.js): [px, py] in pixels off the pixel's middle (an N-rooks set: no two in a row or column), [sx, sy] in the star's radii off its middle (a golden spiral). */
export const SHADOW_TAPS = Array.from({ length: 8 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 8), a = i * 2.399963229728653;
  return { px: (i + 0.5) / 8 - 0.5, py: ((3 * i) % 8 + 0.5) / 8 - 0.5, sx: r * Math.cos(a), sy: r * Math.sin(a) };
});
const SOFT_L = [0, 0, 0]; // (the tap's light direction, one array for every call)
const smooth = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };

/**
 * The rings' shadow on the ball, soft: ringShadowOn's ray taken SOFT_N times over what the pixel covers on the ball and over the star's disc
 * (a different spot of each for each tap), averaged; so a shadow's edge is as soft as the pixel and the star make it, not a stair, and
 * what the sun's ray only just clears the sheet by is partly lit. Each tap counts as much as the ball's own light does there (eased in
 * from the terminator, SHADOW_TERM_LO to SHADOW_TERM_HI, as the ball's shading is), so the shadow thins out into the night side with the light
 * it falls on instead of ending at the line. n the point on the ball (a unit vector); v the pixel's ray (unit, eye to ball); sr, su the view's
 * right and up (the plane a pixel is measured in); Ld toward the star; A the axis; pp the radii a pixel spans at the ball; sunTan the star's
 * angular radius (its radius over its distance).
 */
export function ringShadowSoft(G, nx, ny, nz, vx, vy, vz, Ld, A, sr, su, pp, sunTan) {
  const aL = A[0] * Ld[0] + A[1] * Ld[1] + A[2] * Ld[2];
  if (aL === 0) return 0;
  const mu0 = Math.max(RING.SHADOW_MUV, -(vx * nx + vy * ny + vz * nz)), reach = pp / mu0; // (how far a tap can stray over the ball)
  const lam0 = nx * Ld[0] + ny * Ld[1] + nz * Ld[2];
  if (lam0 < RING.SHADOW_TERM_LO - reach) return 0;
  const s0 = -(A[0] * nx + A[1] * ny + A[2] * nz) / aL, ia = 1 / Math.abs(aL);
  if (s0 < -reach * ia) return 0;
  const sp = s0 > 0 ? s0 : 0, rr0 = Math.hypot(nx + Ld[0] * sp, ny + Ld[1] * sp, nz + Ld[2] * sp);
  const M = 1.5 * reach * (1 + ia) + 2 * sunTan * (sp + reach * ia + 1);
  if (rr0 + M < G.inner || rr0 - M > G.outer) return 0;
  // the star's disc: two axes across the light
  let e1x, e1y, e1z;
  if (Math.abs(Ld[2]) < 0.9) { e1x = -Ld[1]; e1y = Ld[0]; e1z = 0; } else { e1x = 0; e1y = -Ld[2]; e1z = Ld[1]; }
  const il = 1 / Math.hypot(e1x, e1y, e1z); e1x *= il; e1y *= il; e1z *= il;
  const e2x = Ld[1] * e1z - Ld[2] * e1y, e2y = Ld[2] * e1x - Ld[0] * e1z, e2z = Ld[0] * e1y - Ld[1] * e1x;
  const LDi = SOFT_L, half = pp * 0.5;
  let sum = 0;
  for (let i = 0; i < SHADOW_TAPS.length; i++) {
    const T = SHADOW_TAPS[i];
    // the spot on the ball: the pixel's offset across the view, slid along the ray onto the ball's tangent plane there
    const dx = (sr[0] * T.px + su[0] * T.py) * pp, dy = (sr[1] * T.px + su[1] * T.py) * pp, dz = (sr[2] * T.px + su[2] * T.py) * pp;
    const dn = (dx * nx + dy * ny + dz * nz) / mu0;
    let mx = nx + dx + vx * dn, my = ny + dy + vy * dn, mz = nz + dz + vz * dn;
    const ml = 1 / Math.hypot(mx, my, mz); mx *= ml; my *= ml; mz *= ml;
    // the sun's direction from that spot: off the disc's middle by the star's angular radius
    let lx = Ld[0] + sunTan * (e1x * T.sx + e2x * T.sy), ly = Ld[1] + sunTan * (e1y * T.sx + e2y * T.sy), lz = Ld[2] + sunTan * (e1z * T.sx + e2z * T.sy);
    const ll = 1 / Math.hypot(lx, ly, lz); lx *= ll; ly *= ll; lz *= ll;
    const w = smooth(RING.SHADOW_TERM_LO, RING.SHADOW_TERM_HI, mx * lx + my * ly + mz * lz);
    if (w <= 0) continue;
    LDi[0] = lx; LDi[1] = ly; LDi[2] = lz;
    const sh = ringShadowRay(G, mx, my, mz, LDi, A, half);
    if (sh > 0) sum += w * sh;
  }
  return sum / SHADOW_TAPS.length;
}

/**
 * The planet's shadow on the sheet at p (radii from the world's middle): 1 inside the cylinder of the world's radius along the light behind it, 0 outside, a
 * smoothstep between over the edge's half-width w (the star's disc seen from there, sunTan times the way along the shadow, and half a pixel, pp). 0 on the
 * sun's side of the world.
 */
export function planetShadow(px, py, pz, Ld, pp, sunTan) {
  const along = px * Ld[0] + py * Ld[1] + pz * Ld[2];
  if (along >= 0) return 0;
  const d = Math.hypot(px - Ld[0] * along, py - Ld[1] * along, pz - Ld[2] * along), w = -sunTan * along + 0.5 * pp;
  if (w < 1e-9) return d < 1 ? 1 : 0;
  const c = Math.min(1, Math.max(0, (1 + w - d) / (2 * w)));
  return c * c * (3 - 2 * c);
}
