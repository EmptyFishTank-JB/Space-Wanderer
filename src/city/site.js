// A city on its world: the plan for a port's site (world3d.js siteOf: its frame f, r, u, its level h, its pads), made once, and each frame's hand for the card (gpu-city-draw.js):
// the port's axes in the camera's frame, the star in the port's frame, the palette. Pure but for the one WeakMap of plans.
import { v3, rotate, relief, wetAt } from '../flight/world3d.js';
import { bodyTexture, TEX_W, TEX_H } from '../render/celestial.js';
import { lightsOf } from './lights.js';
import { planCity } from './gen.js';
import { paletteOf } from './palette.js';
import { hourOf } from './life.js';
import { climateOf, conditionsNow, lookOf } from './conditions.js';
import { cloudsOf, cloudAt, texUV } from '../flight/sea-draw.js';
import { cloudOffOf } from '../flight/weather.js';

const plans = new WeakMap(), climates = new WeakMap();
/** A site's climate (conditions.js, cached): from its latitude on the body (its axis), the star's class and the city's seed. */
export function climateOfSite(body, site, star) {
  let c = climates.get(site);
  if (!c) {
    const lat = (Math.asin(Math.max(-1, Math.min(1, v3.dot(v3.norm(site.nb), v3.norm(body.axis))))) * 180) / Math.PI;
    c = climateOf({ seed: `${(site.city && site.city.seed) || site.id || site.name}:climate`, lat, star: { cls: (star && (star.cls || (star.b && star.b.cls))) || 'M' }, atmosphere: body.atmosphere === 'thin' ? 'thin' : body.atmosphere === 'none' ? 'none' : 'thick' });
    climates.set(site, c);
  }
  return c;
}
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
  let p = plans.get(site); // (kept by the ground's version too: it stands on relief())
  if (!p || p.ground !== (body.terrainVersion || 1)) { const F = frameOf(body, site); p = { ground: body.terrainVersion || 1, plan: planCity(site.city, { pads: F.pads, ground: F.ground }) }; plans.set(site, p); }
  return p.plan;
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
  const sunS = inP(Lb), hour = hourOf(Lb, site.nb, ax), cond = conditionsNow(climateOfSite(body, site, o.scene.star), o.t || 0, hour), pal = paletteOf(site.city.palette);
  return {
    plan, cam: { e, f: cf, r: cr, u: cu }, org: [-(e[0] * cr[0] + e[1] * cr[1] + e[2] * cr[2]), -(e[0] * cu[0] + e[1] * cu[1] + e[2] * cu[2]), -(e[0] * cf[0] + e[1] * cf[1] + e[2] * cf[2])],
    F: [cr[0], cu[0], cf[0]], R: [cr[1], cu[1], cf[1]], N: [cr[2], cu[2], cf[2]], Rm, sunS, sunEl: sunS[2], time: o.t || 0, hour, translate: !!o.translate, pal, cond, look: lookOf(cond, sunS[2], pal.lit[0]),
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
  if (!L || L.ground !== (body.terrainVersion || 1)) { L = { ground: body.terrainVersion || 1, set: lightsOf(body, (bases || []).filter((b) => b.bodyId === body.id), groundKindOf(body), { relief: (n) => relief(body, n) }) }; lightSets.set(body, L); }
  return L.set;
}

const coverFns = new WeakMap();
/**
 * The world's cloud cover over a body-fixed direction (0..1) at a spin: the same field the sea, the sky and the cloud shadows use (sea-draw.js cloudAt: the world's map, the fair-weather cumulus, a storm), read at the
 * ground's footprint. For the lights seen from orbit: a lit city under cloud is not seen. Bodies without clouds give 0. The function takes the direction and the mission time (the clouds' drift).
 */
export function cloudCoverOf(body) {
  let f = coverFns.get(body);
  if (!f) {
    try {
      const tex = bodyTexture(body.b, body.texSeed), K = cloudsOf(body, tex), [e1, e2, ax] = body.basis, UV = [0, 0];
      f = K.C || K.cu > 0 || K.storm ? (n, mt = 0) => {
        const tx = n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2], ty = n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2], tz = n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2];
        texUV(tx, ty, tz, UV);
        return Math.max(0, Math.min(1, cloudAt(K, cloudOffOf(body, mt), UV[0], UV[1], tx, ty, tz, 700, 3)));
      } : () => 0;
    } catch { f = () => 0; }
    coverFns.set(body, f);
  }
  return f;
}
/** A city site's conditions from where the lights are drawn (orbit): the same struct the streets use, for the site, the clock t (s) and the star in the body's frame (sunB). */
export function cityConditionsAt(body, site, star, t, sunB) {
  return conditionsNow(climateOfSite(body, site, star), t, hourOf(sunB, site.nb, body.axis));
}
