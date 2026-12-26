// Where a jump drops the ship out: how far from the star (the owner, 2026-12-26: a giant's arrival "with this massive star in
// your face", and the star's heat by its surface temperature; docs/DECISIONS.md). Kept apart from continuum.js (the trip) so the
// save's loader (savegame.js clearOfStar) can ask it without the trip's sky. Pure.
import { netStarHeat, C_KMS } from './craft.js';
import { KM_PER_LS } from '../space/system.js';

/** The throttle a flown jump arrives at (the owner, 2026-12-24: 30%, as before; the keyboard's sprung W returns to it when let go). */
export const ARRIVE_THROTTLE = 0.3;
/** The Sun's radius (km, IAU 2015 nominal). */
export const R_SUN_KM = 695700;
/**
 * How far out a jump drops the ship (the owner, 2026-12-26: "for truly large stars like Betelgeuse, arrive and you have this massive
 * star in your face"; docs/DECISIONS.md). In the star's radii:
 *   small      a star up to `smallSun` of the Sun's radii: six radii and 200,000 km, as always (`radii`, `km`);
 *   giants     closer in radii the bigger the star: from the small stars' number at smallSun eased (smoothstep of log radius) to
 *              `bigRadii` at `bigSun` and past it (Betelgeuse 764 R☉: 1.7 radii, its disc 72 degrees across, the default lens's width);
 *   heat       never where the star would heat the ship sooner than `coolS` seconds flying straight at it at ARRIVE_THROTTLE (the
 *              star's heat by its surface temperature: craft.js starHeatIn), so a hot star (Rigel, a white dwarf, the hottest
 *              neutron stars) is arrived at farther out, whatever its size;
 *   floor      never inside `minRadii` (outside the star, its push and its emergency drop at 1.3 radii);
 *   worlds     a giant's never past `worldK` of its innermost world's orbit (the drop between the star and its worlds), the heat's
 *              and the floor's limits kept.
 * Deterministic: a function of the star (radius, surface temperature) and its worlds' orbits.
 */
export const ARRIVE = { radii: 6, km: 2e5, smallSun: 2, bigSun: 764, bigRadii: 1.7, minRadii: 1.45, coolS: 15, worldK: 0.5 };
/** The arrival's distance in radii by size alone (ARRIVE's small and giant rules), for a star of radiusKm. */
export function arrivalRadii(radiusKm) {
  const A = ARRIVE, small = A.radii + A.km / radiusKm, rs = radiusKm / R_SUN_KM;
  if (rs <= A.smallSun) return small;
  const n2 = A.radii + A.km / (A.smallSun * R_SUN_KM), t = Math.min(1, Math.log(rs / A.smallSun) / Math.log(A.bigSun / A.smallSun)), e = t * t * (3 - 2 * t);
  return n2 + (A.bigRadii - n2) * e;
}
/**
 * The seconds a ship dropped at n radii of a star has, flying straight at it at ARRIVE_THROTTLE in gravitational cruise (craft.js's
 * speed: from 30 km/s, rising at most e^0.75 a second to the throttle's share of a quarter of its height), before the star heats
 * it (craft.js netStarHeat > 0) or it reaches the emergency drop; Infinity past `cap` seconds. star: { R (km), b: { tempK } }.
 */
export function coolSeconds(star, n, cap = 60) {
  const R = star.R, dt = 1 / 30;
  let alt = (n - 1) * R, sc = 30, t = 0;
  while (t < cap) {
    const d = alt / R + 1;
    if (netStarHeat(star, d) > 0) return t;
    if (alt < 0.3 * R) return Infinity; // (the emergency drop came first, cool: the drop is radius's)
    const lim = Math.max(Math.min(30, Math.max(0.6, alt / 5)), Math.min(2001 * C_KMS, alt / 4)), goal = Math.max(Math.min(30, Math.max(0.6, alt / 5)), ARRIVE_THROTTLE * lim);
    sc = Math.exp(Math.log(sc) + Math.max(-1.6 * dt, Math.min(0.75 * dt, Math.log(goal) - Math.log(sc))));
    alt -= sc * dt; t += dt;
  }
  return Infinity;
}
/** The nearest (radii) a ship can drop at a star and have ARRIVE.coolS seconds before it heats, flying straight in (coolSeconds). */
export function heatSafeRadii(star) {
  if (coolSeconds(star, ARRIVE.minRadii) >= ARRIVE.coolS) return ARRIVE.minRadii;
  let lo = ARRIVE.minRadii, hi = 4;
  while (coolSeconds(star, hi) < ARRIVE.coolS) { lo = hi; hi *= 2; if (hi > 1e7) return hi; }
  for (let k = 0; k < 40; k++) { const m = Math.sqrt(lo * hi); if (coolSeconds(star, m) >= ARRIVE.coolS) hi = m; else lo = m; }
  return hi;
}
/**
 * The arrival's distance from a scene's star (km): ARRIVE's rules (size, heat, floor, worlds). A star of up to 2 of the Sun's radii
 * no hotter than its heat allows is at six radii and 200,000 km exactly, as before.
 */
export function arrivalDistance(scene) {
  const S = scene.star, R = S.R, A = ARRIVE, safe = Math.max(A.minRadii, heatSafeRadii(S)) * R;
  if (R / R_SUN_KM <= A.smallSun) return Math.max(R * A.radii + A.km, safe); // (as before, to the kilometer, where the heat allows)
  let D = arrivalRadii(R) * R;
  const top = ((scene.sys && scene.sys.bodies) || []).filter((b) => b.parent === 'star' && b.a > 0);
  if (top.length) D = Math.min(D, A.worldK * Math.min(...top.map((b) => b.a)) * KM_PER_LS);
  return Math.max(D, safe);
}

