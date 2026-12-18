// A craft against its world's city, for the flight step (craft.js flyStep): the craft's step from `prev` to where its velocity took it, put into the port's frame (m, the card's
// own: site.f, site.r, site.nb), swept through the city's boxes (collide.js), and the correction put back. A wall is slid along (the face's part of the speed removed, the rest
// kept less a little rubbing); a roof with the gear down, gentle and level, is landed on; anything harder is a knock (c.impact, m/s: career.js damageFor wears the hull by it).
// c.cityHit (m/s into a face, set on the step it happened) and c.cityScrape (m/s along one, 0 when clear) are for the pilot's sound and shake.
import { cityOf } from './site.js';
import { colliderOf, moveSphere, makeHit } from './collide.js';

/** The sphere that stands for a craft in a street (m): its hull's half height, a touch under. A ship's wings are wider than that: only the middle of it is solid. */
export const hullRadius = (spec) => Math.max(0.5, (spec.cityR ?? spec.box[2] * 0.65));
/** Landing on a roof: the gear's rules (craft.js groundContact): down, no faster than this (m/s) into it. */
export const ROOF_LAND_MS = 7;
const A = new Float64Array(3), B = new Float64Array(3), V = new Float64Array(3), HIT = makeHit();
export const lastHit = HIT;

/**
 * Collide craft c (in a world's turning frame, km) after its step from `prev` (km). Returns 0 (clear), 1 (touched) or 2 (landed on a roof: c.cityUp is the world's up there, for the caller to level the hull to). `land(c, roofZ)` is the pilot's say.
 * Touches nothing and costs a few multiplications when the craft is far from every city, or above its towers.
 */
export function cityContact(scene, c, prev, input, dt, say) {
  c.cityScrape = 0;
  const body = scene.byId[c.fr.id], bases = scene.bases;
  if (!body || !bases) return 0;
  for (let i = 0; i < bases.length; i++) {
    const site = bases[i];
    if (!site.city || site.bodyId !== body.id) continue;
    const Rm = body.R + site.h, nb = site.nb, f = site.f, r = site.r, o = c.p;
    const rx = o[0] - nb[0] * Rm, ry = o[1] - nb[1] * Rm, rz = o[2] - nb[2] * Rm;
    const px = (rx * f[0] + ry * f[1] + rz * f[2]) * 1000, py = (rx * r[0] + ry * r[1] + rz * r[2]) * 1000, pz = (rx * nb[0] + ry * nb[1] + rz * nb[2]) * 1000;
    const plan = cityOf(body, site); if (!plan) return 0;
    if (Math.hypot(px - plan.center[0], py - plan.center[1]) > plan.radius + 150) return 0;
    const col = colliderOf(plan);
    if (pz > col.top + 120) return 0;
    const S = c.spec, rad = hullRadius(S), lift = rad - S.clear * 1000; // (the sphere's middle: its bottom at the gear's feet)
    const q = prev, qx = q[0] - nb[0] * Rm, qy = q[1] - nb[1] * Rm, qz = q[2] - nb[2] * Rm;
    A[0] = (qx * f[0] + qy * f[1] + qz * f[2]) * 1000; A[1] = (qx * r[0] + qy * r[1] + qz * r[2]) * 1000; A[2] = (qx * nb[0] + qy * nb[1] + qz * nb[2]) * 1000 + lift;
    B[0] = px; B[1] = py; B[2] = pz + lift;
    const v = c.v; V[0] = (v[0] * f[0] + v[1] * f[1] + v[2] * f[2]) * 1000; V[1] = (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) * 1000; V[2] = (v[0] * nb[0] + v[1] * nb[1] + v[2] * nb[2]) * 1000;
    const b0 = B[0], b1 = B[1], b2 = B[2], v0 = V[0], v1 = V[1], v2 = V[2];
    moveSphere(col, A, B, V, rad, HIT, dt);
    if (!HIT.hit) return 0;
    // the correction, back onto the world's axes (km, km/s)
    const dX = (B[0] - b0) / 1000, dY = (B[1] - b1) / 1000, dZ = (B[2] - b2) / 1000, wX = (V[0] - v0) / 1000, wY = (V[1] - v1) / 1000, wZ = (V[2] - v2) / 1000;
    const np = [c.p[0] + f[0] * dX + r[0] * dY + nb[0] * dZ, c.p[1] + f[1] * dX + r[1] * dY + nb[1] * dZ, c.p[2] + f[2] * dX + r[2] * dY + nb[2] * dZ];
    const nv = [c.v[0] + f[0] * wX + r[0] * wY + nb[0] * wZ, c.v[1] + f[1] * wX + r[1] * wY + nb[1] * wZ, c.v[2] + f[2] * wX + r[2] * wY + nb[2] * wZ];
    const up = c.u[0] * nb[0] + c.u[1] * nb[1] + c.u[2] * nb[2];
    if (HIT.roof && c.gear && HIT.impact < ROOF_LAND_MS && up > 0.82 && !(input.up > 0) && c.kind !== 'rover') {
      // set down on a roof: still, level to it (as groundContact settles on the ground)
      c.p = np; c.v = [0, 0, 0]; c.throttle = 0; c.mode = 'landed'; c.cityUp = nb;
      say(c, 'Touchdown on a rooftop', 3);
      return 2;
    }
    c.p = np; c.v = nv;
    c.cityHit = HIT.impact; c.cityScrape = HIT.scrape;
    if (HIT.impact > 3) {
      c.impact = Math.max(c.impact || 0, HIT.impact * (c.gear && HIT.roof ? 0.5 : 1));
      c.shake = Math.max(c.shake || 0, Math.min(1, 0.25 + HIT.impact * 0.01));
      say(c, HIT.roof ? 'Hard contact: a rooftop' : 'Collision: the city', 1.5);
    } else if (HIT.scrape > 4) c.shake = Math.max(c.shake || 0, Math.min(0.35, 0.08 + HIT.scrape * 0.002));
    return 1;
  }
  return 0;
}
