// What stands on a world's ground, TERRAIN VERSION 2 (docs/terrain/contract.md): rocks, stones and plants on the cube-face lattice (cubesphere.js), no latitude or longitude anywhere, so no date line,
// no pole and no cube edge shows in them. A thing is named by (layer, face, level, ix, iy): the same one at every level of detail and on every visit. One description for the touch (world3d.js
// boulderTop / rockTop) and the picture (render.js detail()), both from instanceAt: the pose is worked out once, in float64.
// HOOK FOR STAGE 3: registerScatterLayer adds a layer; a rock layer's shapes come from the pool (rock-pool.js: 64 + 32 shapes a world on the cube-face lattice, an instance a shape, a size, a
// turn, the slope's lean and a depth sunk in; stage 3, docs/terrain/rocks/README.md), a layer with its own shape(kind, a, b, seed) keeps that; cellsOfPatch (cubesphere.js) lists a patch's cells.
// Stage 3 also makes the rocks' density local (rockLocal: clusters, slope, height, the version 4 climate's rain and biome) and adds pebbles (the card's only, not felt) and outcrops on steep ground.
import { v3, terrainOf } from './world3d.js';
import { heightAt, seaAt, groundNormal } from './terrain-sample.js';
import { rockOf } from './rocks.js';
import { poolOf, pickShape, shapeVerts, trisOf, LOD_N, lodVerts, vnoise } from './rock-pool.js';
import { planetFlags } from './terrain3.js';
import { dryFlags } from './terrain3.js';
import { earthAt, EARTH_CLASSES } from '../render/earthmap.js';
import { isSol } from './geology.js';
import { latOfBody } from './dry-regions.js';
import { faceDir, latticeLevel, cellsPerEdge, cellCenter, cellAreaM2, cellsNear, FACES, cellSizeM, NARROWEST } from './cubesphere.js';

/** The share of each world type's cells that hold a rock, against a rocky world's. */
export const STONY = { rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 };
/** Rocks don't stand on ground steeper than this (degrees): steep ground is stage 3's outcrops and cliffs. */
export const MAX_SLOPE_DEG = 35;
/** How far a rock's up leans to the ground's normal from straight up. */
export const LEAN = 0.7;
/** A cell's thing stands within this share of the cell, round its middle. */
export const JITTER = 0.9;

const LAYERS = new Map();
/**
 * Add a layer: { id, off (seed offset), cellM (requested cell size), dens(body) (share of cells of the requested size that hold one), rock (true: posed on the slope, culled on steep ground),
 * collide (true: touched), farM (nothing of one is farther from its middle than this), shape(kind, a, b, seed) (a rock's facets; leave it out for the pool's), and stage 3's: pool (a rock from
 * rock-pool.js), lean (how far up leans to the ground's normal), minSlope and maxSlope (degrees), boost (the cells' chance is raised by this and thinned again by local(): the most local may give),
 * local(body, layer, dir, pose, hKm) (0..boost: the density here against the world's).
 */
export function registerScatterLayer(layer) { LAYERS.set(layer.id, Object.freeze({ rock: false, collide: false, farM: 0, lean: LEAN, minSlope: 0, maxSlope: MAX_SLOPE_DEG, boost: 1, ...layer, shape: layer.shape || (layer.rock ? null : rockOf), pool: !!layer.rock && !layer.shape })); return LAYERS.get(layer.id); }
export const scatterLayer = (id) => LAYERS.get(id);
export const scatterLayers = () => [...LAYERS.values()];

const stony = (b) => STONY[b.b.type] ?? 0.7;
/** The rocks' density here against the world's (stage 3): its clusters, the slope, the height and, on version 4, the climate's rain and biome. At most ROCK_BOOST. */
export const ROCK_BOOST = 3.5;
/** A biome's rocks against the world's (planet-climate.js BIOMES order): bare cold and dry ground has more, forests and rainforests far fewer (soil and litter cover them). */
export const BIOME_ROCK = [0.9, 1.5, 0.55, 1.6, 1.15, 0.6, 0.45, 0.3, 1.1, 1.5, 0.75, 0.5, 0.28];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The clusters alone (no ground asked): a field of rock-strewn patches and bare ground between, two scales of noise on the ground's meters (no face, no seam); its mean about 1. */
export function rockCluster(body, layer, dir) {
  const Rm = body.R * 1000, cs = layer.cellM * (layer.id === 'outcrop' ? 4 : 7), sd = ((body.seed || 1) + layer.off * 3) | 0;
  const c = 0.5 + 0.5 * (0.7 * vnoise((dir[0] * Rm) / cs, (dir[1] * Rm) / cs, (dir[2] * Rm) / cs, sd) + 0.3 * vnoise((dir[0] * Rm) / (cs * 0.35), (dir[1] * Rm) / (cs * 0.35), (dir[2] * Rm) / (cs * 0.35), sd + 9));
  return (0.1 + 2.1 * c * c) / 0.62;
}
/** The most rockLocal's other factors (slope, height, biome) can give: a cell whose cluster times this is under its draw is out before the ground is asked. */
export const localBound = (body, layer) => (layer.id === 'outcrop' ? 1.6 : 1.8) * 1.25 * (body.terrainVersion >= 4 ? 1.6 : 1);
export function rockLocal(body, layer, dir, pose, hKm) {
  let k = rockCluster(body, layer, dir);
  const sl = pose.slope;
  if (layer.id === 'outcrop') k *= sstep((layer.minSlope * Math.PI) / 180, ((layer.minSlope + 14) * Math.PI) / 180, sl) * 1.6;
  else k *= (0.55 + 0.8 * sstep(0.05, 0.42, sl)) / 0.75;
  if (body.relief > 0) k *= 0.8 + 0.45 * Math.max(0, Math.min(1, hKm / body.relief));
  if (body.terrainVersion >= 4) { const pf = planetFlags(body, dir, hKm); if (pf && pf.biome != null) k *= BIOME_ROCK[pf.biome] ?? 1; }
  return Math.min(ROCK_BOOST, k);
}
registerScatterLayer({ id: 'boulder', off: 0, cellM: 40, dens: (b) => 0.32 * stony(b), rock: true, collide: true, farM: 22, boost: ROCK_BOOST, local: rockLocal });
registerScatterLayer({ id: 'stone', off: 977, cellM: 7, dens: (b) => 0.45 * stony(b), rock: true, collide: true, farM: 2.5, boost: ROCK_BOOST, local: rockLocal });
registerScatterLayer({ id: 'plant', off: 1954, cellM: 7, dens: (b) => (b.b.type === 'earth_like' || (b.b.signals && b.b.signals.bio > 0 && b.atmosphere) ? 0.6 : 0) });
// (stage 3's layers, seed offsets 2931 + 977 k: the trees and the rest of the flora take the first few, the rocks k = 8 and 9 (docs/terrain/contract.md section 2))
/** Outcrops and cliff chunks: big jointed rock standing out of steep ground (18 to 65 degrees), sunk a third or more, leaning nearly with the slope; felt. */
registerScatterLayer({ id: 'outcrop', off: 2931 + 977 * 8, cellM: 60, dens: (b) => 0.025 * stony(b) + 0.01, rock: true, collide: true, farM: 17, lean: 0.88, minSlope: 18, maxSlope: 65, boost: ROCK_BOOST, local: rockLocal });
/** Pebbles: a few centimeters to 16, the card's only (the processor keeps what it drew), not felt. */
registerScatterLayer({ id: 'pebble', off: 2931 + 977 * 9, cellM: 2.5, dens: (b) => 0.4 * stony(b), rock: true, collide: false, farM: 0.2, maxSlope: 40, boost: ROCK_BOOST, local: rockLocal });

/** Whether a world has things on its ground. */
export const hasScatter = (body) => !!body && !!body.b && body.relief > 0 && body.b.type !== 'water_world';

/** An integer hash of a cell and a draw, 0..1 (murmur3's finisher over the three mixed: neighboring draws and cells are unrelated). */
export function cellHash(ix, iy, seed, k = 0) {
  let h = Math.imul(ix | 0, 0xcc9e2d51) ^ Math.imul(iy | 0, 0x1b873593) ^ Math.imul((seed + Math.imul(k, 0x9e3779b9)) | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** A layer's seed on a face of a world. */
export const layerSeed = (body, layer, f) => ((body.seed || 1) + layer.off + 7919 * f) | 0;
/** A layer's lattice on a world: { level, K }. */
export function latticeOf(body, layer) {
  const level = latticeLevel(body.R * 1000, layer.cellM);
  return { level, K: cellsPerEdge(level) };
}

/** The share of this cell that holds something (the chance: the same density to the km² wherever the cell is on the cube). */
export const chance = (body, layer, K, ix, iy) => Math.min(0.95, (layer.dens(body) * (layer.boost || 1) * cellAreaM2(body.R * 1000, K, ix, iy)) / (layer.cellM * layer.cellM));

/** The body-fixed direction a cell's thing stands at, or null where the cell is empty (integers choose, floats place). No ground is asked. */
export function placeAt(body, layer, f, ix, iy, out = [0, 0, 0]) {
  const { K } = latticeOf(body, layer), s = layerSeed(body, layer, f);
  if (!(cellHash(ix, iy, s) < chance(body, layer, K, ix, iy))) return null;
  return faceDir(f, cellCenter(K, ix) + ((cellHash(ix, iy, s, 11) - 0.5) * 2 * JITTER) / K, cellCenter(K, iy) + ((cellHash(ix, iy, s, 12) - 0.5) * 2 * JITTER) / K, out);
}

/** Whether a rock or plant at nn is left out: in the sea, in a city, or round a settlement's pads, a mark or a probe's landing (body.clearings). */
export function cleared(body, nn) {
  if (body.seas && seaAt(body, nn)) return true;
  for (const fl of body.flats || []) if (fl.city && Math.acos(Math.min(1, v3.dot(nn, fl.n))) * body.R < fl.r) return true;
  for (const list of [body.clearings, body.marked]) for (const c of list || []) if (Math.acos(Math.min(1, v3.dot(nn, c.n))) * body.R < c.r) return true;
  return false;
}

/**
 * The pose a thing stands in at nn: { G (km, body-fixed: its foot's middle), east, north, up (unit), slope (rad) }, or null on ground too steep for a rock. A rock's up leans 70% to the ground's own
 * normal; its east is the face's u axis laid on that plane (no pole), its own yaw is in its shape; and it is sunk by what the lean lifts its downhill feet.
 */
function poseAt(body, layer, f, nn, rock) {
  const h = heightAt(body, nn), R = body.R;
  let up = nn, slope = 0, sink = 0;
  if (layer.rock) {
    const gn = groundNormal(body, nn, Math.max(1, rock.s0 * 0.5), h);
    slope = Math.acos(Math.max(-1, Math.min(1, v3.dot(gn, nn))));
    if (slope > (layer.maxSlope * Math.PI) / 180 || slope < (layer.minSlope * Math.PI) / 180) return null;
    const ln = layer.lean;
    up = v3.norm([ln * gn[0] + (1 - ln) * nn[0], ln * gn[1] + (1 - ln) * nn[1], ln * gn[2] + (1 - ln) * nn[2]]);
    const off = Math.acos(Math.min(1, v3.dot(up, gn)));
    sink = Math.max(0, rock.reach * Math.sin(off) - rock.s0 * 0.08) / 1000;
  }
  const s = FACES[f][1], k = v3.dot(s, up), east = v3.norm([s[0] - up[0] * k, s[1] - up[1] * k, s[2] - up[2] * k]);
  return { G: v3.mul(nn, R + h - sink), east, north: v3.cross(up, east), up, slope, h };
}

const MAX_CACHE = 30000;
/** The body's made instances (kept while the ground is the same: a world's drainage fading in moves it, and then nothing is kept). */
function cacheOf(body) {
  const P = terrainOf(body), key = `${body.seed}:${body.relief}:${body.terrainVersion}:${P ? `${P.riv ? 1 : 0}:${P.rivK ?? 1}` : ''}`;
  if (!body._scatter || body._scatter.key !== key) body._scatter = { key, map: new Map() };
  return body._scatter.map;
}

/** Terrain version 3's dry land (stage 3): no plants in a desert (Earth: the map's own desert and arid ground too), and no rocks on sand or a playa's crust. Versions 1 and 2: as before. */
export function dryBare(body, layer, dir) {
  if (!(body.terrainVersion >= 3) || !body.b || !body.basis) return false;
  const f = dryFlags(body, dir);
  if (layer.rock) return f.sand > 0.5 || f.playa > 0.5;
  if (f.arid > 0.35) return true;
  if (!isSol(body) || body.b.id !== 'earth') return false;
  const [e1, e2] = body.basis, lon = Math.atan2(v3.dot(dir, e2), v3.dot(dir, e1));
  return /^(desert|arid)$/.test(EARTH_CLASSES[earthAt((latOfBody(body, dir) * 180) / Math.PI, (lon * 180) / Math.PI)]);
}

/**
 * The thing of one cell, or null: { id, layer, f, ix, iy, nn (its up: the lean), dir (its direction from the world's middle), G, east, north, slope, h1, h2, h3 (its own draws), rock (its facets, for
 * a rock) }. It does not ask whether it is cleared (cleared(), which changes with marks).
 */
export function instanceAt(body, layer, f, ix, iy) {
  const map = cacheOf(body), key = `${layer.id}:${f}:${ix}:${iy}`;
  let it = map.get(key);
  if (it !== undefined) return it;
  it = null;
  const dir = placeAt(body, layer, f, ix, iy);
  if (dir && !dryBare(body, layer, dir)) {
    const s = layerSeed(body, layer, f), h = (k) => cellHash(ix, iy, s, k);
    if (layer.local === rockLocal && !(h(16) * layer.boost < rockCluster(body, layer, dir) * localBound(body, layer))) { map.set(key, null); return null; } // (out on its clusters alone: rockLocal can give no more)
    const rock = !layer.rock ? null : layer.pool ? new PoolRock(poolOf(body), layer.id, h(20), h(21), h(22), h(23)) : layer.shape(layer.id, (h(20) * 2147483647) | 0, (h(21) * 2147483647) | 0, (h(22) * 2147483647) | 0);
    const pose = poseAt(body, layer, f, dir, rock);
    if (pose && layer.local && !(h(16) * layer.boost < layer.local(body, layer, dir, pose, pose.h))) { map.set(key, null); return null; } // (thinned: the density here, stage 3)
    if (pose) it = { id: `${layer.id}:${f}:${latticeOf(body, layer).level}:${ix}:${iy}`, layer, f, ix, iy, dir, nn: pose.up, G: pose.G, east: pose.east, north: pose.north, slope: pose.slope, h1: h(13), h2: h(14), h3: h(15), rock };
  }
  map.set(key, it);
  if (map.size > MAX_CACHE) map.delete(map.keys().next().value);
  return it;
}

/** The height (km from the world's middle) where the line out along the unit direction q last leaves the rock's facets, or -Infinity where it misses. The very triangles that are drawn. */
export function rockRadius(body, it, q) {
  const { G, east, north, nn: up, rock } = it, t0 = v3.dot(G, q);
  const px = q[0] * t0 - G[0], py = q[1] * t0 - G[1], pz = q[2] * t0 - G[2];
  let ox = (px * east[0] + py * east[1] + pz * east[2]) * 1000, oy = (px * north[0] + py * north[1] + pz * north[2]) * 1000, oz = (px * up[0] + py * up[1] + pz * up[2]) * 1000;
  let dx = v3.dot(q, east), dy = v3.dot(q, north), dz = v3.dot(q, up), V = rock.verts, scale = 1;
  if (rock instanceof PoolRock) {
    // (the pool's shape at unit reach, the line taken into its own frame: turned back, its lift taken off, its size divided out; the hit's distance scaled back)
    if (ox * ox + oy * oy > rock.reach * rock.reach * 1.0001 && (dx * dx + dy * dy) < 1e-6) return -Infinity;
    const c = rock.cy, sn = rock.sy, S = rock.s0;
    [ox, oy] = [(ox * c + oy * sn) / S, (-ox * sn + oy * c) / S]; oz = (oz - rock.lift) / S;
    [dx, dy] = [dx * c + dy * sn, -dx * sn + dy * c];
    V = rock.unit; scale = S;
  }
  let best = -Infinity;
  for (const [a, b, c] of rock.hi) {
    const A = V[a], B = V[b], C = V[c];
    const e1x = B[0] - A[0], e1y = B[1] - A[1], e1z = B[2] - A[2], e2x = C[0] - A[0], e2y = C[1] - A[1], e2z = C[2] - A[2];
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const sx = ox - A[0], sy = oy - A[1], sz = oz - A[2], u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x, w = (dx * kx + dy * ky + dz * kz) / det;
    if (w < -1e-9 || u + w > 1 + 1e-9) continue;
    const t = (e2x * kx + e2y * ky + e2z * kz) / det;
    if (t > best) best = t;
  }
  return best === -Infinity ? best : t0 + (best * scale) / 1000;
}

const CPU = new WeakMap(), UNIT = new Map();
const unitVerts = (S) => { let v = UNIT.get(S); if (!v) { v = shapeVerts(S, 0); UNIT.set(S, v); if (UNIT.size > 512) UNIT.delete(UNIT.keys().next().value); } return v; };
/**
 * A rock of the pool (stage 3): { pool shape S, kind, s0 (its reach, m), reach, peak (its top over the ground, m), lift (m: its middle over the ground plane, its foot sunk by `bury` of its height),
 * yaw (cy, sy), bury, idx (the pool's index) }. verts and hi are the finest LOD in the rock's own meters (the touch's and the tests'; worked out when asked), cpu the processor's own lighter pair
 * (LOD 2 near, LOD 3 far: { verts, hi, lo, tint }); the card reads idx, s0, yaw and lift and works the same vertices out (gpu-rock-pool-glsl.js).
 */
export class PoolRock {
  constructor(pool, layer, u1, u2, u3, u4) {
    const p = pickShape(pool, layer, u1, u2, u3, u4), S = pool.shapes[p.idx], H = S.zMax - S.zMin;
    this.idx = p.idx; this.kind = p.kind; this.s0 = p.s; this.reach = p.s; this.yaw = p.yaw; this.cy = Math.cos(p.yaw); this.sy = Math.sin(p.yaw); this.bury = p.bury;
    this.lift = -(S.zMin + p.bury * H) * p.s; this.peak = (S.zMax - S.zMin) * (1 - p.bury) * p.s; this.lookId = pool.lookId;
    Object.defineProperty(this, 'S', { value: S, enumerable: false });
  }
  /** The finest LOD's vertices at unit reach (shared by every rock of the shape). */
  get unit() { return unitVerts(this.S); }
  get hi() { return trisOf(0); }
  /** The finest LOD's vertices in the rock's own meters (x east, y north, z up from the ground plane at its middle). */
  get verts() { return this.place(this.unit); }
  place(U) { const s = this.s0, c = this.cy, sn = this.sy, z = this.lift; return U.map(([x, y, w]) => [(x * c - y * sn) * s, (x * sn + y * c) * s, w * s + z]); }
  /** The processor's pair (it keeps the few facets it drew: LOD 2 near, LOD 3 far), made when it first draws the rock. */
  get cpu() {
    let c = CPU.get(this);
    if (!c) {
      const a = shapeVerts(this.S, 2), b = shapeVerts(this.S, 3), n = a.length, hi = trisOf(2), lo = trisOf(3).map(([x, y, z]) => [x + n, y + n, z + n]), tint = [];
      for (let f = 0; f < hi.length + lo.length; f++) { const v = cellHash(f, this.idx, 77) - 0.5, w = cellHash(this.idx, f, 78) - 0.5; tint.push([1 + v * 0.22 + w * 0.06, 1 + v * 0.22, 1 + v * 0.22 - w * 0.08]); }
      c = { verts: this.place([...a, ...b]), hi, lo, tint, s0: this.s0, peak: this.peak, reach: this.reach };
      CPU.set(this, c);
    }
    return c;
  }
}
/** A pool rock's LOD count and the vertices a LOD has (for the card's tables). */
export const POOL_LODS = LOD_N.length, poolVerts = (k) => lodVerts(LOD_N[k]);

/** How high (km over the ground at q) a layer's rocks stand at the unit direction q; 0 where there's none. */
export function scatterTop(body, q, id) {
  const layer = LAYERS.get(id);
  if (!layer || !layer.collide || !hasScatter(body)) return 0;
  const { K } = latticeOf(body, layer), far = layer.farM / 1000 / body.R, at = [0, 0, 0];
  let top = 0, hq;
  cellsNear(q, body.R * 1000, K, layer.farM, (f, ix, iy) => {
    if (!placeAt(body, layer, f, ix, iy, at)) return;
    const dx = at[0] - q[0], dy = at[1] - q[1], dz = at[2] - q[2];
    if (dx * dx + dy * dy + dz * dz > far * far) return; // (most are nowhere near: the ground isn't asked)
    const it = instanceAt(body, layer, f, ix, iy);
    if (!it || cleared(body, it.dir)) return;
    const r = rockRadius(body, it, q);
    if (r === -Infinity) return;
    const t = r - body.R - (hq === undefined ? (hq = heightAt(body, q)) : hq);
    if (t > top) top = t;
  });
  return top;
}

/** How many cells past a layer's reach a window is gathered, and how far the eye goes before it is gathered again. */
export const WINDOW_KEEP = 3;
/**
 * The things of a layer within reachM of the eye's direction d, and some more: an array of instances. Kept in store (an object of the caller's) while the eye stays within WINDOW_KEEP cells of where it
 * was gathered, so a frame walks what there is and no more.
 */
export function scatterWindow(store, body, layer, d, reachM) {
  const { K } = latticeOf(body, layer), Rm = body.R * 1000, cell = cellSizeM(Rm, K), w = store[layer.id];
  const moved = w ? Math.acos(Math.min(1, v3.dot(d, w.d))) * Rm : Infinity;
  if (w && w.reachM === reachM && w.gen === body._scatterGen && w.map === cacheOf(body) && moved <= WINDOW_KEEP * NARROWEST * cell) return w.items;
  const items = [], wide = reachM + WINDOW_KEEP * cell, lim = (wide + cell) / Rm, at = [0, 0, 0];
  cellsNear(d, Rm, K, wide, (f, ix, iy) => {
    faceDir(f, cellCenter(K, ix), cellCenter(K, iy), at);
    const dx = at[0] - d[0], dy = at[1] - d[1], dz = at[2] - d[2];
    if (dx * dx + dy * dy + dz * dz > lim * lim) return;
    const it = instanceAt(body, layer, f, ix, iy);
    if (it && !cleared(body, it.dir)) items.push(it);
  });
  store[layer.id] = { d: d.slice(), reachM, items, map: cacheOf(body), gen: body._scatterGen };
  return items;
}

/** A settlement's pads are clear of rocks out this far (km) from its middle. */
export const PAD_CLEAR = 0.45;
/** A surface mark or a probe's landing is clear out this far (km: terrain-sync.js). */
export const MARK_CLEAR = 0.025;
/** A rock's facets that face up (what a wheel or a foot comes down on): a pool rock's whose outward normal is within 50 degrees of up, rocks.js's crown. For the tests and the tools. */
export function topFacets(rock) {
  if (!(rock instanceof PoolRock)) return rock.hi.slice(-rock.N);
  const V = rock.verts;
  return rock.hi.filter(([a, b, c]) => { const A = V[a], B = V[b], C = V[c], u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]) || 1, m = (A[2] + B[2] + C[2]) / 3; return n[2] / l > 0.64 && m > rock.peak * 0.3; });
}
/** A rock's highest vertex ([x, y, z] in its own meters): rocks.js's crown, a pool rock's top. */
export function crownOf(rock) {
  if (!(rock instanceof PoolRock)) return rock.verts[2 * rock.N];
  return rock.verts.reduce((a, v) => (v[2] > a[2] ? v : a));
}
