// What stands on a world's ground, TERRAIN VERSION 2 (docs/terrain/contract.md): rocks, stones and plants on the cube-face lattice (cubesphere.js), no latitude or longitude anywhere, so no date line,
// no pole and no cube edge shows in them. A thing is named by (layer, face, level, ix, iy): the same one at every level of detail and on every visit. One description for the touch (world3d.js
// boulderTop / rockTop) and the picture (render.js detail()), both from instanceAt: the pose is worked out once, in float64.
// HOOK FOR STAGE 3: registerScatterLayer adds a layer; a layer's shape(inst) gives its facets (today rocks.js rockOf; the pool of 64 + 32 shapes replaces it there), and cellsOfPatch
// (cubesphere.js) lists a patch's cells.
import { v3, terrainOf } from './world3d.js';
import { heightAt, seaAt, groundNormal } from './terrain-sample.js';
import { rockOf } from './rocks.js';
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
 * collide (true: touched), farM (nothing of one is farther from its middle than this), shape(kind, a, b, seed) }.
 */
export function registerScatterLayer(layer) { LAYERS.set(layer.id, Object.freeze({ rock: false, collide: false, farM: 0, shape: rockOf, ...layer })); return LAYERS.get(layer.id); }
export const scatterLayer = (id) => LAYERS.get(id);
export const scatterLayers = () => [...LAYERS.values()];

const stony = (b) => STONY[b.b.type] ?? 0.7;
registerScatterLayer({ id: 'boulder', off: 0, cellM: 40, dens: (b) => 0.32 * stony(b), rock: true, collide: true, farM: 22 });
registerScatterLayer({ id: 'stone', off: 977, cellM: 7, dens: (b) => 0.45 * stony(b), rock: true, collide: true, farM: 2.5 });
registerScatterLayer({ id: 'plant', off: 1954, cellM: 7, dens: (b) => (b.b.type === 'earth_like' || (b.b.signals && b.b.signals.bio > 0 && b.atmosphere) ? 0.6 : 0) });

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
export const chance = (body, layer, K, ix, iy) => Math.min(0.95, (layer.dens(body) * cellAreaM2(body.R * 1000, K, ix, iy)) / (layer.cellM * layer.cellM));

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
    if (slope > (MAX_SLOPE_DEG * Math.PI) / 180) return null;
    up = v3.norm([LEAN * gn[0] + (1 - LEAN) * nn[0], LEAN * gn[1] + (1 - LEAN) * nn[1], LEAN * gn[2] + (1 - LEAN) * nn[2]]);
    const off = Math.acos(Math.min(1, v3.dot(up, gn)));
    sink = Math.max(0, rock.reach * Math.sin(off) - rock.s0 * 0.08) / 1000;
  }
  const s = FACES[f][1], k = v3.dot(s, up), east = v3.norm([s[0] - up[0] * k, s[1] - up[1] * k, s[2] - up[2] * k]);
  return { G: v3.mul(nn, R + h - sink), east, north: v3.cross(up, east), up, slope };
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
    const rock = layer.rock ? layer.shape(layer.id, (h(20) * 2147483647) | 0, (h(21) * 2147483647) | 0, (h(22) * 2147483647) | 0) : null;
    const pose = poseAt(body, layer, f, dir, rock);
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
  const ox = (px * east[0] + py * east[1] + pz * east[2]) * 1000, oy = (px * north[0] + py * north[1] + pz * north[2]) * 1000, oz = (px * up[0] + py * up[1] + pz * up[2]) * 1000;
  const dx = v3.dot(q, east), dy = v3.dot(q, north), dz = v3.dot(q, up), V = rock.verts;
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
  return best === -Infinity ? best : t0 + best / 1000;
}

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
