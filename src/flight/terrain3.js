// Terrain version 3's ground (docs/terrain/landforms-plan.md, contract.md): the world's broad shape (plates, or the dry worlds' own), its craters, then the landforms (landforms.js), the sea, and the
// settlements' flats. heightSmooth3() is the function; felt3() is what is stood on: THE FINEST DRAWN TRIANGLES (the unified terrain's own lattice and diagonal), so the wheels, the gear and the boots
// meet the picture even on a cliff. relief() (world3d.js) is felt3() on version 3. Versions 1 and 2 never come here.
import { fbm3 } from '../render/gfx.js';
import { terrainBase3, broadDry } from './terrain.js';
import { wetAt, wetShare, terrainOf, tdir, cratersOf, SEA_H } from './world3d.js';
import { faceDir, dirToFace, maxLevel, edgeM, PATCH_CELLS } from './cubesphere.js';
import { geologyOf, isSol } from './geology.js';
import { landforms } from './landforms.js';
import { dryLand, dryDamp, packRegions, MAX_DRY } from './drylands.js';
import { dryRegions, SOL_DRY } from './dry-regions.js';

/** Whether version 3 has a ground of its own for a body (solid, with a relief, not a water world's sea). */
export const hasV3 = (body) => !!body && body.relief > 0 && body.type !== 'water_world' && !!body.basis;
/** The finest vertex spacing (m) of a world's surface (the grid under the wheels). */
export const finestSpacingM = (body) => edgeM(body.R * 1000, maxLevel(body.R * 1000)) / PATCH_CELLS;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The ground distance (km) between two unit directions, by the chord (as the card's float32 can). */
const groundKm = (a, b, R) => 2 * Math.asin(Math.min(1, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 0.5)) * R;

/** The craters (km), world3d.js craterRelief's shape, the distance by the chord. */
export function craterRelief3(craters, n, R, relief) {
  let h = 0;
  for (const C of craters) {
    if (dot(n, C.n) < C.cosOut) continue;
    const th = groundKm(n, C.n, 1) / C.rad, depth = Math.min(R * C.rad * 0.05, relief * 1.2);
    h += th < 0.84 ? -depth * (1 - (th / 0.84) ** 2) * 0.9 + depth * 0.1 : depth * 0.35 * Math.max(0, 1 - Math.abs(th - 0.92) / 0.23);
  }
  return h;
}

/** A dry world's broad shape (no plates): [height in units of the relief, roughness]. world3d.js rawRelief's large terms. */
export function dryBase3(seed, x, y, z) {
  const spine = (1 - Math.abs(fbm3(x * 9 + 3, y * 9, z * 9 - 2, seed + 13, 3) * 2 - 1)) ** 4;
  const big = fbm3(x * 3 + 11, y * 3 + 7, z * 3, seed, 4) - 0.5, mid = fbm3(x * 40, y * 40, z * 40, seed + 5, 3) - 0.5;
  return [big * 1.4 + mid * 0.3 + spine * 0.35, clamp(0.5 + 1.6 * mid + 0.4 * spine, 0.3, 1)];
}

/** How much of a range's height there is room for on ground already u (units of the relief) high: the tallest country takes smaller ranges. */
export const roomOf = (u) => 1 - 0.55 * smooth(0.25, 0.85, u);
/**
 * How far the landforms are let at n: kc (the coast: 0 at the sea), kf (the settlements: 0 on and right round their ground), then the two numbers landforms() takes. flats: every settlement's flat
 * on the world (their places and radii only are read).
 */
export function fades(n, R, flats, kc, river) {
  let kf = 1;
  for (const fl of flats || []) { const d = groundKm(n, fl.n, R); if (d < fl.r * 2.2 + 10) kf = Math.min(kf, smooth(fl.r * 2.2 + 2, fl.r * 2.2 + 10, d)); }
  return { kDry: kc * kf, fadeK: kc * kf * (1 - smooth(0.02, 0.25, river)), detailK: kc * (0.3 + 0.7 * kf) * (1 - 0.6 * smooth(0.05, 0.4, river)) };
}
/** The settlements' leveled ground on version 3: flat within its radius, a wide apron out. heights in km. */
export function applyFlats3(h, n, R, flats) {
  for (const fl of flats || []) {
    const d = groundKm(n, fl.n, R), out = fl.r * 2.2 + 2;
    if (d < out) { const k = clamp((out - d) / (out - fl.r), 0, 1); h += (fl.h - h) * k * k * (3 - 2 * k); }
  }
  return h;
}

/**
 * What sort of dry land a world has (stage 3), or null: 'sol' (the authored places), 'water' (by climate), 'arid' (a dry world with air: everywhere), 'methane'. Airless worlds have no wind; a
 * crushing air (Venus) and the ice worlds wait for stage 4, unless the world's record asks (body.b.landforms.dry: true).
 */
export function drySort(body) {
  if (typeof location !== 'undefined' && /[?&]drylands=0\b/.test(location.search || '')) return null; // (?drylands=0: stage 2's ground, for comparing)
  const b = body.b || {}, air = b.atmosphere || body.atmosphere, type = b.type || body.type, G = geologyOf(body);
  if (G.airless || type === 'water_world' || (b.landforms && b.landforms.dry === false)) return null;
  if (isSol(body)) return SOL_DRY[b.id] ? 'sol' : null;
  if (type === 'earth_like') return 'water';
  if (G.liquid === 'methane') return 'methane';
  if (b.landforms && b.landforms.dry) return 'arid';
  if (air === 'crushing' || type === 'icy' || type === 'ammonia') return null;
  return 'arid';
}

const LAND = [0, 0];
/** The broad ground for the placing of regions: { u (units of the relief), land, mount, rough }. */
function broadAt(body, n) {
  const P = terrainOf(body), G = geologyOf(body);
  if (P) {
    const { h: u, mount } = broadDry(P, tdir(body, n));
    return { u, land: !body.seas || u > 0.01, mount, rough: 0.5 };
  }
  const [u, rough] = dryBase3(G.seed, n[0], n[1], n[2]);
  return { u, rough, mount: 0, land: !body.seas || wetShare(body, n) < 0.4 };
}
/** How high (m) the ranges and scarps stand over the broad ground at n: what a generated world's region is placed clear of (sand lies in basins and plains, and flattens what is under it). */
function reliefAt(body, n) {
  const G = geologyOf(body), B = broadAt(body, n), Rm = body.R * 1000;
  return landforms(G, n[0] * Rm, n[1] * Rm, n[2] * Rm, 500, B.mount, B.rough, 1, 0, roomOf(B.u))[0];
}
/** The ground's height (m) at n with no dry land on it and no rivers, on a 200 m grid: what a playa lies flat at. */
function levelAt(body, n) {
  const G = geologyOf(body), B = broadAt(body, n), Rm = body.R * 1000;
  const f = fades(n, body.R, null, 1, 0);
  const L = landforms(G, n[0] * Rm, n[1] * Rm, n[2] * Rm, 200, 0, B.rough, f.fadeK * 0.3, f.detailK * 0.3, roomOf(B.u));
  return (body.relief * B.u + craterRelief3(cratersOf(body), n, body.R, body.relief)) * 1000 + L[0];
}
/** A world's dry regions, made once (the tables both twins read): { list, count, data (drylands.js packRegions) }. */
export function dryOf(body) {
  if (body._dry) return body._dry;
  const sort = drySort(body);
  const list = sort ? dryRegions(body, geologyOf(body), sort, (n) => broadAt(body, n), (n) => levelAt(body, n), (n) => reliefAt(body, n), sort === 'sol' ? SOL_DRY[body.b.id] : null) : [];
  return (body._dry = { sort, list, count: Math.min(MAX_DRY, list.length), data: packRegions(list, body.R * 1000) });
}
const DRY = { own: 0, par: 0, pw: 0, pl: 0, flags: [0, 0, 0, 0] };
/** The dry land's marks at a body-fixed direction, for the tools and for a world's own looks: { sand, playa, strata, arid } (0..1) and the height it adds (m). */
export function dryFlags(body, n, sM = finestSpacingM(body)) {
  const regs = dryOf(body), Rm = body.R * 1000;
  dryLand(regs, geologyOf(body), n[0] * Rm, n[1] * Rm, n[2] * Rm, sM, 1, DRY);
  return { sand: DRY.flags[0], playa: DRY.flags[1], strata: DRY.flags[2], arid: DRY.flags[3], addM: DRY.own };
}
/**
 * Version 3's height (km over the world's radius) at a body-fixed unit direction n, at vertex spacing sM (m): [own, the parent grid's (2 sM)]. flats: the settlements' flats to level (default the
 * body's). Pure in the world's own data.
 */
export function heightSmooth3(body, n, sM = finestSpacingM(body), flats = body.flats, out = [0, 0]) {
  const G = geologyOf(body), R = body.relief, P = terrainOf(body);
  let u, rough, mount = 0, river = 0, kc = 1, wet = false, B = null;
  if (P) {
    B = terrainBase3(P, tdir(body, n));
    u = B.h; rough = B.rough; mount = B.mount; river = B.river;
    // (a plate world's sea is where the broad ground is under 0, as wetAt says: asked of it only while the rivers are still fading in)
    if (body.seas) { wet = P.rivK !== undefined && P.rivK < 1 ? wetAt(body, n, 3) : u < 0; kc = smooth(0, 0.06, u); }
  } else wet = body.seas && wetAt(body, n, 3);
  if (wet) { out[0] = out[1] = applyFlats3(SEA_H, n, body.R, flats); return out; }
  if (!P) {
    [u, rough] = dryBase3(G.seed, n[0], n[1], n[2]);
    if (body.seas) kc = smooth(0.02, 0.45, 0.5 - wetShare(body, n));
  }
  const base = R * u + craterRelief3(cratersOf(body), n, body.R, R), f = fades(n, body.R, body.flats, kc, river), Rm = body.R * 1000, px = n[0] * Rm, py = n[1] * Rm, pz = n[2] * Rm;
  const regs = dryOf(body), damp = regs.count ? dryDamp(regs, G, px, py, pz) * f.kDry : 0; // (stage 3: sand fills the lows and lies flat; the ranges and the rolling detail give way to it)
  landforms(G, px, py, pz, sM, mount, rough, f.fadeK * (1 - damp), f.detailK * (1 - 0.85 * damp), roomOf(u), LAND);
  if (regs.count) dryLand(regs, G, px, py, pz, sM, f.kDry, DRY); else { DRY.own = DRY.par = DRY.pw = 0; }
  for (let k = 0; k < 2; k++) {
    let h = base + (LAND[k] + (k ? DRY.par : DRY.own)) / 1000;
    h += (DRY.pl / 1000 - h) * DRY.pw; // (a playa lies flat)
    if (body.seas) h = Math.max(h, SEA_H + 0.004);
    out[k] = applyFlats3(h, n, body.R, flats);
  }
  return out;
}

const MAX_HEIGHTS = 300000;
const TMP = [0, 0], D = [0, 0, 0];
/** The finest grid's vertex heights, kept (cleared when the drainage fades in or the flats change). */
function vertexStore(body, flats) {
  const P = body._terr, key = `${body.seed}:${body.relief}:${body.terrainVersion}:${P ? `${P.riv ? 1 : 0}:${P.rivK ?? 1}` : ''}:${(body.flats || []).length}:${flats === body.flats ? 'a' : (flats || []).length}`;
  let s = body._v3 && body._v3.get(flats || 0);
  if (!s || s.key !== key) { (body._v3 ??= new Map()).set(flats || 0, (s = { key, map: new Map() })); if (body._v3.size > 4) body._v3 = new Map([[flats || 0, s]]); }
  return s.map;
}

/**
 * The ground as it is drawn nearest (km over the radius): the triangle of the finest grid that n falls in, its three corners' heights, flat between (the mesh's own diagonal, gpu-terrain-glsl.js
 * TERRAIN_VS: from (0, 0) to (1, 1)). No morph near the eye: nothing there is coarser.
 */
export function felt3(body, n, flats = body.flats) {
  const Rm = body.R * 1000, L = maxLevel(Rm), K = PATCH_CELLS * 2 ** L, sM = edgeM(Rm, L) / PATCH_CELLS;
  const { f, u, v } = dirToFace(n), a = ((u + 1) / 2) * K, b = ((v + 1) / 2) * K, i = clamp(Math.floor(a), 0, K - 1), j = clamp(Math.floor(b), 0, K - 1), fa = a - i, fb = b - j;
  const map = vertexStore(body, flats);
  const at = (x, y) => {
    const key = (f * (K + 1) + x) * (K + 1) + y;
    let h = map.get(key);
    if (h === undefined) {
      faceDir(f, -1 + (2 * x) / K, -1 + (2 * y) / K, D);
      h = heightSmooth3(body, D, sM, flats, TMP)[0];
      if (map.size >= MAX_HEIGHTS) map.clear();
      map.set(key, h);
    }
    return h;
  };
  const h00 = at(i, j), h11 = at(i + 1, j + 1);
  return fa >= fb ? h00 + fa * (at(i + 1, j) - h00) + fb * (h11 - at(i + 1, j)) : h00 + fb * (at(i, j + 1) - h00) + fa * (h11 - at(i, j + 1));
}
