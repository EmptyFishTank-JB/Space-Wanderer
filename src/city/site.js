// A city on its world: the plan for a port's site (world3d.js siteOf: its frame f, r, u, its level h, its pads), made once, and each frame's hand for the card (gpu-city-draw.js):
// the port's axes in the camera's frame, the star in the port's frame, the palette. Pure but for the one WeakMap of plans.
import { v3, rotate, relief, wetAt } from '../flight/world3d.js';
import { bodyTexture, TEX_W, TEX_H } from '../render/celestial.js';
import { lightsOf } from './lights.js';
import { planCity } from './gen.js';
import { paletteOf } from './palette.js';
import { hourOf } from './life.js';

const plans = new WeakMap();
/** The port's frame helpers: a point (x north, y east, m) of the port's plane as a body-fixed direction, and the pads in that frame. */
export function frameOf(body, site) {
  const Rm = body.R * 1000;
  const dir = (x, y) => v3.norm(v3.add(site.nb, v3.mul(v3.add(v3.mul(site.f, x), v3.mul(site.r, y)), 1 / Rm)));
  const ground = (x, y) => (relief(body, dir(x, y)) - site.h) * 1000; // (m over the port's level: 0 on the leveled field)
  const pads = site.pads.map((p) => { const d = v3.sub(p.nb, site.nb); return { x: v3.dot(d, site.f) * Rm, y: v3.dot(d, site.r) * Rm, r: p.r * 1000 }; });
  return { dir, ground, pads };
}
/** A site's city plan (cached), or null where it has none. */
export function cityOf(body, site) {
  if (!site || !site.city) return null;
  let p = plans.get(site);
  if (!p) { const F = frameOf(body, site); p = planCity(site.city, { pads: F.pads, ground: F.ground }); plans.set(site, p); }
  return p;
}
/** The local hour (0..24, 12 at the star's noon) at a site on its world now. */
export const siteHour = (body, site) => hourOf(rotate(v3.norm(v3.mul(body.c, -1)), body.axis, -body.spin), site.nb, body.axis);
/** The reach (m) from the city's middle within which it is drawn at all. */
export const SHOW_M = 26000;
/**
 * The card's hand for a frame: { plan, cam (the eye and the camera's axes in the port's frame, for culling), org, F, R, N (the port's origin and axes in the camera's frame), Rm, sunS, sunEl, time, translate, pal },
 * or null where no city is near. o: the frame's options (the scene's bases, the camera, the clock; o.translate: the player has the translator), body: the world the eye is near.
 */
export function cityHand(o, body, raster) {
  const site = (o.scene.bases || []).find((b) => b.bodyId === body.id && b.city);
  if (!site) return null;
  const plan = cityOf(body, site);
  if (!plan) return null;
  const { cam } = o, ax = body.axis, sp = -body.spin;
  const eyeB = rotate(v3.sub(cam.p, body.c), ax, sp), fB = rotate(cam.f, ax, sp), rB = rotate(cam.r, ax, sp), uB = rotate(cam.u, ax, sp);
  const Lb = rotate(v3.norm(v3.mul(body.c, -1)), ax, sp);
  const rel = v3.sub(eyeB, v3.mul(site.nb, body.R + site.h)), Rm = body.R * 1000;
  const inP = (v) => [v3.dot(v, site.f), v3.dot(v, site.r), v3.dot(v, site.nb)];
  const e = inP(rel).map((x) => x * 1000), cf = inP(fB), cr = inP(rB), cu = inP(uB);
  if (Math.hypot(e[0] - plan.center[0], e[1] - plan.center[1]) > SHOW_M) return null;
  const sunS = inP(Lb);
  return {
    plan, cam: { e, f: cf, r: cr, u: cu }, org: [-(e[0] * cr[0] + e[1] * cr[1] + e[2] * cr[2]), -(e[0] * cu[0] + e[1] * cu[1] + e[2] * cu[2]), -(e[0] * cf[0] + e[1] * cf[1] + e[2] * cf[2])],
    F: [cr[0], cu[0], cf[0]], R: [cr[1], cu[1], cf[1]], N: [cr[2], cu[2], cf[2]], Rm, sunS, sunEl: sunS[2], time: o.t || 0, hour: hourOf(Lb, site.nb, ax), translate: !!o.translate, pal: paletteOf(site.city.palette),
  };
}

/** What a body-fixed direction is on, from the world's own map (the one it is drawn with, world3d.js wetAt): 'sea', 'ice' (white), 'desert' (sand) or 'land'. Bodies without seas count as land. */
export function groundKindOf(body) {
  if (!body.seas) return () => 'land';
  const tex = bodyTexture(body.b, body.texSeed), [e1, e2, ax] = body.basis;
  return (n) => {
    if (wetAt(body, n)) return 'sea';
    const lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(n, ax)))), lon = Math.atan2(v3.dot(n, e2), v3.dot(n, e1));
    let fu = ((lon / (Math.PI * 2)) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
    const fv = Math.max(0, Math.min(TEX_H - 1, Math.round((lat / Math.PI + 0.5) * (TEX_H - 1)))), k = (fv * TEX_W + (fu | 0)) * 3, r = tex.data[k], g = tex.data[k + 1], b = tex.data[k + 2];
    if (r > 190 && g > 190 && b > 190) return 'ice';
    if (r > g * 1.12 && g > b * 1.2 && r > 140) return 'desert';
    return 'land';
  };
}
const lightSets = new WeakMap();
/** A world's lights (lights.js lightsOf), made once: its ports from the scene's bases, the scatter of towns over its land. */
export function worldLights(body, bases) {
  let L = lightSets.get(body);
  if (!L) { L = lightsOf(body, (bases || []).filter((b) => b.bodyId === body.id), groundKindOf(body), { relief: (n) => relief(body, n) }); lightSets.set(body, L); }
  return L;
}
