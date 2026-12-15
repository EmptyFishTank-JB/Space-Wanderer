// What the chase camera sees over a craft: the stretch of road its body hides ahead of its nose. Pure: no DOM. The craft's silhouette is its mesh's vertices
// seen from the side (x along the craft, z up; the origin the speeder's own point, which floats `hover` over the ground, the same for the slab and the models), the eye
// is where the chase camera puts it (back and up from the origin, speedfx.js's numbers with the craft's hint), and the road is the ground along the centerline.
import { speederMesh } from './speedermesh.js';
import { vehicleMesh, isVehicle, chaseHint } from '../vehicles/model.js';
import { FX } from './speedfx.js';
import { SPEEDER } from './speeder.js';

const cache = new Map();
/** A craft's side silhouette: [[x, z]...] (its LOD 1 mesh's vertices; the slab's for 'placeholder'). */
export function silhouette(id) {
  let p = cache.get(id);
  if (!p) { p = (isVehicle(id) ? vehicleMesh(id, 1) : speederMesh(0)).flatMap((q) => q.pts).map((v) => [v[0], v[2]]); cache.set(id, p); }
  return p;
}
/** Where the chase camera is for a craft (m behind and over its origin) at rest (u = 0) or at the top speed with no pull (u = 1) or braking from it (u = 1, brake). */
export function chaseEye(id, u = 0, brake = false) {
  const h = chaseHint(id), C = FX.cam;
  return { back: C.back * h.back - C.speedIn * u - (brake ? C.brake : 0), up: C.up + h.up - C.upLow * u };
}
/**
 * How far ahead of the craft's nose (m) the road is hidden by the craft from an eye `back` m behind its origin and `up` m over it: the distance to the nearest road the
 * eye sees over every part of it, beyond which all of the road shows. 0 when the nose is not in the way.
 */
export function hiddenRoad(id, back, up, hover = SPEEDER.hover) {
  const pts = silhouette(id), nose = Math.max(...pts.map((p) => p[0]));
  let hidden = 0;
  for (let xg = nose; xg < nose + 400; xg += 0.5) {
    for (const [x, z] of pts) {
      if (x > xg) continue;
      if (z > up + (-hover - up) * ((x + back) / (xg + back))) { hidden = xg - nose; break; }
    }
  }
  return hidden;
}
/** The hidden road (m ahead of the nose) for a craft's chase camera at rest, at its speed and braking from it. */
export function roadHidden(id) {
  const at = (u, b) => { const e = chaseEye(id, u, b); return hiddenRoad(id, e.back, e.up); };
  return { rest: at(0, false), speed: at(1, false), brake: at(1, true) };
}
