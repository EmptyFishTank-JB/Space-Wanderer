// Which worlds grow the flora, and terrain version 1's plant cells (flora.js's far list and flora-collide.js's trunks both ask). Its own module, free of the card's code, so the
// collision (which craft.js imports) brings no shader into the flight's imports. Pure: no DOM.
import { v3, atLatLon, relief } from './world3d.js';
import { hash } from '../render/gfx.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { isLakeWorld, lakeWet, iceMarginM } from './lakes.js';
import { floraOf } from './flora-place.js';
import { herdSpeciesOf } from './herds.js';

/** Terrain version 1's plant cells (render.js detail()'s latitude grid: the same seeds, the same tests): the instance of cell (i, j), or null. tex: the world's texture (its seas). */
export function v1Plant(body, tex, i, j, hOf = null) {
  const R0 = body.R, seed = body.seed || 1, dth = 7 / 1000 / R0;
  if (!(hash(i, j, seed + 2 * 977) < 0.6)) return null;
  const la = (i + hash(i, j, seed + 11)) * dth, lo = (j + hash(i, j, seed + 12)) * (dth / Math.max(0.15, Math.cos((i + 0.5) * dth))), nn = atLatLon(body, la, lo);
  if (wetV1(body, tex, nn)) return null;
  for (const fl of body.flats || []) if (fl.city && Math.acos(Math.min(1, v3.dot(nn, fl.n))) * R0 < fl.r) return null;
  return { G: v3.mul(nn, R0 + (hOf ? hOf(nn) : relief(body, nn))), nn, h1: hash(i, j, seed + 13), h2: hash(i, j, seed + 14), h3: hash(i, j, seed + 15) };
}
/** render.js detail()'s wet(): nothing stands in a sea, a lake or on the sea ice. */
export function wetV1(body, tex, d) {
  if (isLakeWorld(body)) return lakeWet(body, d) || iceMarginM(body, d) < Infinity;
  if (body.b.type === 'water_world') return true;
  if (body.b.type !== 'earth_like' || !tex) return false;
  const [e1, e2, ax] = body.basis, TAU = 2 * Math.PI;
  const lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(d, ax)))), lon = Math.atan2(v3.dot(d, e2), v3.dot(d, e1));
  let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  const fv = Math.max(0, Math.min(TEX_H - 1, Math.round((lat / Math.PI + 0.5) * (TEX_H - 1)))), k = (fv * TEX_W + (fu | 0)) * 3;
  if (tex.sea) return tex.sea[k / 3] === 1;
  return tex.data[k + 2] > tex.data[k] * 1.6 && tex.data[k + 2] > tex.data[k + 1] * 1.08;
}
/** Whether a world grows the flora (detail()'s own test: a living world, not one with herds of its own (Kelvaris) nor Nyxar). */
export function growsFlora(body) {
  if (!body || !body.b || !body.relief || body.b.type === 'water_world') return false;
  if (!floraOf(body)) return false;
  if (herdSpeciesOf(body).length || body.b.authored === 'nyxar') return false;
  return true;
}
