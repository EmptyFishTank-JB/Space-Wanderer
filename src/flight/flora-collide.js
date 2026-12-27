// What of the flora is solid (docs/flora/README.md, "Solid things and ships"): tree trunks, big shrubs and cacti stop the Beetle and a suit on foot; small plants and grass stay
// passable. A ship down (or coming down) clears the plants under its hull, so a tree is never inside it. The very plants that are drawn: the same cells and seeds as the
// renderer's (version 1: flora.js v1Plant on render.js detail()'s grid; versions 2 and 3: scatter.js instanceAt, its cleared() left out), picked by flora-place.js pickPlant.
// Pure: no DOM. Only the cells within reach are asked, and a world's picks are kept, so a frame costs a few microseconds.
import { v3, relief, solid, atLatLon } from './world3d.js';
import { hash } from '../render/gfx.js';
import { bodyTexture } from '../render/celestial.js';
import { versionOf, TERRAIN_V2 } from './terrain-version.js';
import { scatterLayer, latticeOf, instanceAt, cleared, hasScatter, placeAt } from './scatter.js';
import { cellsNear, faceDir, cellCenter, cellSizeM } from './cubesphere.js';
import { pickPlant, floraOf } from './flora-place.js';
import { growsFlora, v1Plant } from './flora-cells.js';
import { CLEAR_TALL, CLEAR_CROWN } from './flora-const.js';
import { genSolid, alienSpecies } from './flora-gen.js';

/**
 * The solid species: trunk (the radius that stops you, m at scale 1: the trunk's, a mangrove's stilts, a kapok's buttresses, a bush's woody middle) and each variant's [height, reach] (m at scale 1,
 * as assets/flora/flora.json has them: the test holds them to it). Anything not here is walked and driven through.
 */
export const SOLID = {
  spruce: { trunk: 0.32, v: [[14.35, 5.24], [22.3, 7.93], [16.95, 5.55]] },
  pine: { trunk: 0.38, v: [[23, 10.37], [19.92, 8.92], [18.92, 9.29]] },
  krummholz: { trunk: 0.7, v: [[1.21, 1.1], [2.16, 1.89]] },
  oak: { trunk: 0.62, v: [[12.59, 15.55], [10.76, 11.97], [14.37, 13.65]] },
  maple: { trunk: 0.35, v: [[17.77, 12.21], [16.37, 10.4], [15.27, 10.03]] },
  birch: { trunk: 0.23, v: [[16.14, 7.14], [13.93, 6.67], [13.26, 5.92]] },
  kapok: { trunk: 1.6, v: [[24.55, 11.62], [26.94, 13.91]] },
  acacia: { trunk: 0.25, v: [[5.36, 8.47], [5.83, 10.6], [5.98, 9.97]] },
  mangrove: { trunk: 1.0, v: [[6.64, 6.3], [7.5, 6.31]] },
  snag: { trunk: 0.42, v: [[15.15, 3.43], [13.5, 3.18]] },
  coconut: { trunk: 0.3, v: [[18.65, 8.26], [19.33, 8.37], [18.2, 8.51]] },
  fan_palm: { trunk: 0.34, v: [[19.13, 6.1], [14.39, 6.12]] },
  bush: { trunk: 0.6, v: [[1.47, 1.56], [2.91, 2.72], [2.16, 2.59]] },
  scrub: { trunk: 0.45, v: [[1.8, 2.09], [1.82, 1.6], [1.28, 1.4]] },
  saguaro: { trunk: 0.27, v: [[5.76, 1.34], [10.29, 1.46], [11.07, 1.75]] },
  prickly_pear: { trunk: 0.4, v: [[1.04, 0.58], [1.06, 0.62], [0.9, 0.49]] },
  yucca: { trunk: 0.22, v: [[2.55, 1.44], [3.82, 1.83], [2.02, 1.12]] },
  lantern: { trunk: 0.57, v: [[5.57, 7.4], [5.56, 7.62]] },
  fan_tree: { trunk: 0.3, v: [[14.25, 6.88], [12.09, 5.95]] },
  spiral: { trunk: 0.55, v: [[7.65, 3.47], [9.33, 4.26]] },
  cap: { trunk: 0.42, v: [[3.37, 2.21], [4.06, 2.65]] },
};
/** A generated species' trunk (flora-gen.js genSolid: from its parameters, no mesh needed; an alien world's own three by its seed), kept by world. */
function solidGen(body, id) {
  if (!/^ga?_/.test(id)) return null;
  if (!/^ga_/.test(id)) return genSolid(id);
  const k = `${body.seed}:${id}`;
  if (!solidGen.m || solidGen.k !== body.seed) { solidGen.m = new Map(); solidGen.k = body.seed; }
  if (!solidGen.m.has(k)) solidGen.m.set(k, genSolid(id, alienSpecies(body.seed)[id]));
  return solidGen.m.get(k);
}
/** A ship clears this far past its hull (m); which plants and how much of their crowns: CLEAR_TALL and CLEAR_CROWN (flora-const.js; the card's same sums). */
export const CLEAR_MARGIN = 1.5;
/** A ship clears from CLEAR_FROM m over the ground on its way down, all of it by CLEAR_ALL (m: the plants fade out on a dither, and back in as it leaves). */
export const CLEAR_FROM = 60, CLEAR_ALL = 25;

// (solid only while the flora is what is drawn: the graphics card sets it (gpu-flora.js), the processor's plants clear it (render.js detail()): nothing invisible is ever hit)
let shown = false;
export const floraShown = (on) => { if (on !== undefined) shown = !!on; return shown; };

/**
 * The ship's clearing on each body, once a frame (terrain-sync.js): body.floraPads = [{ c (km, body-fixed: the hull box's middle on the craft), f, r (its ahead and starboard, unit), hl, hw
 * (half sizes, m, the margin in), k (0..1, how far cleared) }]. crafts: the ship and the skiff.
 */
export function syncFloraPads(scene, crafts) {
  for (const b of scene.bodies) if (b.floraPads) b.floraPads.length = 0;
  for (const c of crafts) {
    if (!c || !c.fr || c.fr.kind !== 'spin' || !c.spec) continue;
    const body = scene.byId[c.fr.id];
    if (!body || !solid(body) || !growsFlora(body)) continue;
    let k = 1;
    if (c.mode !== 'landed') {
      const agl = (v3.len(c.p) - body.R - relief(body, v3.norm(c.p)) - c.spec.clear) * 1000;
      k = Math.max(0, Math.min(1, (CLEAR_FROM - agl) / (CLEAR_FROM - CLEAR_ALL)));
    }
    if (!(k > 0)) continue;
    const [hl, hw] = c.spec.box, bc = c.spec.boxC || [0, 0, 0];
    const mid = v3.add(c.p, v3.mul(v3.add(v3.mul(c.f, bc[0]), v3.mul(c.r, bc[1])), 0.001));
    (body.floraPads || (body.floraPads = [])).push({ c: mid, f: c.f.slice(), r: c.r.slice(), hl: hl + CLEAR_MARGIN, hw: hw + CLEAR_MARGIN, k });
  }
}
/** How far a plant at G (km) standing h m tall and reaching r m is cleared by the body's pads (0 not at all .. 1 gone). */
export function clearedBy(body, G, h, r) {
  if (!(h > CLEAR_TALL)) return 0;
  let most = 0;
  for (const p of body.floraPads || []) {
    const d = v3.sub(G, p.c), x = v3.dot(d, p.f) * 1000, y = v3.dot(d, p.r) * 1000, m = CLEAR_CROWN * r;
    if (Math.abs(x) < p.hl + m && Math.abs(y) < p.hw + m) most = Math.max(most, p.k);
  }
  return most;
}

/** Terrain version 1's plant cells whose plant stands within reachM of the unit direction d. */
function v1Near(body, d, reachM, visit) {
  const R0 = body.R, dth = 7 / 1000 / R0, lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(d, body.basis[2])))), lon = Math.atan2(v3.dot(d, body.basis[1]), v3.dot(d, body.basis[0]));
  const span = Math.ceil(reachM / 7), ic = Math.floor(lat / dth), seed = body.seed || 1, lim = (reachM / 1000 / R0) ** 2;
  let tex;
  if (!body._flV1 || body._flV1.seed !== body.seed) body._flV1 = { seed: body.seed, map: new Map() };
  const M = body._flV1.map;
  for (let i = ic - span - 1; i <= ic + span; i++) {
    const dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth)), jc = Math.floor(lon / dph), m = Math.ceil((span * dth) / dph);
    for (let j = jc - m - 1; j <= jc + m; j++) {
      if (!(hash(i, j, seed + 2 * 977) < 0.6)) continue;
      const nn = atLatLon(body, (i + hash(i, j, seed + 11)) * dth, (j + hash(i, j, seed + 12)) * dph);
      if ((nn[0] - d[0]) ** 2 + (nn[1] - d[1]) ** 2 + (nn[2] - d[2]) ** 2 > lim) continue;
      const key = `${i}:${j}`;
      let it = M.get(key);
      if (it === undefined) {
        if (tex === undefined) tex = body.b.type === 'earth_like' ? bodyTexture(body.b, body.texSeed) : null;
        it = v1Plant(body, tex, i, j);
        M.set(key, it);
        if (M.size > 2000) M.delete(M.keys().next().value);
      }
      if (it) visit(it);
    }
  }
}

/** The solid plants standing within reachM (m) of a body-fixed point p (km): [{ G (its foot, km), r (the trunk's radius, m), h (its height, m), id }]. */
export function solidsNear(body, p, reachM) {
  const out = [];
  if (!floraShown() || !growsFlora(body)) return out;
  const d = v3.norm(p), fl = floraOf(body);
  const take = (it) => {
    const pk = pickPlant(body, it, fl), so = pk && (SOLID[pk.id] || solidGen(body, pk.id));
    if (!so) return;
    const [vh, vr] = so.v[Math.min(so.v.length - 1, pk.v)], h = vh * pk.s, r = so.trunk * pk.s;
    const dx = it.G[0] - p[0], dy = it.G[1] - p[1], dz = it.G[2] - p[2];
    // (the foot against the point along the ground: the height between them is left out)
    const up = dx * d[0] + dy * d[1] + dz * d[2];
    if (Math.hypot(dx - d[0] * up, dy - d[1] * up, dz - d[2] * up) * 1000 > reachM + r) return;
    if (clearedBy(body, it.G, h, vr * pk.s) >= 0.5) return; // (under a ship: gone once it is more gone than not)
    out.push({ G: it.G, r, h, id: pk.id });
  };
  const reach = reachM + 2.5; // (the widest trunk)
  if (versionOf(body) >= TERRAIN_V2 && hasScatter(body)) {
    const layer = scatterLayer('plant'), { K } = latticeOf(body, layer), Rm = body.R * 1000, at = [0, 0, 0], lim = ((reach + cellSizeM(Rm, K)) / Rm) ** 2;
    cellsNear(d, Rm, K, reach, (f, ix, iy) => {
      faceDir(f, cellCenter(K, ix), cellCenter(K, iy), at);
      if ((at[0] - d[0]) ** 2 + (at[1] - d[1]) ** 2 + (at[2] - d[2]) ** 2 > lim || !placeAt(body, layer, f, ix, iy)) return;
      const it = instanceAt(body, layer, f, ix, iy);
      if (it && !cleared(body, it.dir)) take(it);
    });
  } else if (body.basis) v1Near(body, d, reach, take);
  return out;
}

/** The Beetle's hull (a box round (bx, 0), half sizes hl, hw, in its own frame: x ahead, y to starboard) against a trunk at (x, y) of radius r: null clear of it, else { depth (m), nx, ny (into the trunk) }. */
export function boxHit(x, y, r, bx, hl, hw) {
  const qx = Math.max(bx - hl, Math.min(bx + hl, x)), qy = Math.max(-hw, Math.min(hw, y)), dx = x - qx, dy = y - qy, dist = Math.hypot(dx, dy);
  if (dist >= r) return null;
  if (dist > 1e-6) return { depth: r - dist, nx: dx / dist, ny: dy / dist };
  // (the trunk's middle inside the hull: out by the nearest face)
  const ox = hl - Math.abs(x - bx), oy = hw - Math.abs(y);
  return ox < oy ? { depth: ox + r, nx: Math.sign(x - bx) || 1, ny: 0 } : { depth: oy + r, nx: 0, ny: Math.sign(y) || 1 };
}

/**
 * The Beetle against the trunks: moves c.p out of any it has driven into (along the ground), and returns the deepest meeting { nx, ny (in the craft's frame, into the trunk), id } or null.
 * hop: how high it is off the ground (m: over a small plant's top it clears it).
 */
export function roverMeetsFlora(body, c) {
  const [hl, hw] = c.spec.box, bx = (c.spec.boxC || [0])[0], hop = c.hop || 0;
  let worst = null;
  for (const s of solidsNear(body, c.p, Math.hypot(hl + Math.abs(bx), hw))) {
    if (hop > s.h) continue;
    const n = v3.norm(c.p), f = v3.norm(v3.sub(c.f, v3.mul(n, v3.dot(c.f, n)))), rr = v3.norm(v3.sub(c.r, v3.add(v3.mul(n, v3.dot(c.r, n)), v3.mul(f, v3.dot(c.r, f)))));
    const d = v3.sub(s.G, c.p), hit = boxHit(v3.dot(d, f) * 1000, v3.dot(d, rr) * 1000, s.r, bx, hl, hw);
    if (!hit) continue;
    c.p = v3.add(c.p, v3.mul(v3.add(v3.mul(f, hit.nx), v3.mul(rr, hit.ny)), -hit.depth / 1000));
    if (!worst || hit.depth > worst.depth) worst = { ...hit, id: s.id };
  }
  return worst;
}

/** A suit on foot against the trunks (radius 0.3 m, c.hz its boots over the ground, m): moves c.p out of any it has walked into; whether it met one. */
export function walkerMeetsFlora(body, c, radius = 0.3) {
  let met = false;
  for (const s of solidsNear(body, c.p, radius)) {
    if ((c.hz || 0) > s.h) continue;
    const n = v3.norm(c.p), d = v3.sub(c.p, s.G), flat = v3.sub(d, v3.mul(n, v3.dot(d, n))), dist = v3.len(flat) * 1000, need = s.r + radius;
    if (dist >= need) continue;
    const out = dist > 1e-4 ? v3.norm(flat) : v3.norm(v3.sub(v3.mul(c.f, -1), v3.mul(n, -v3.dot(c.f, n))));
    c.p = v3.add(c.p, v3.mul(out, (need - dist) / 1000));
    met = true;
  }
  return met;
}
