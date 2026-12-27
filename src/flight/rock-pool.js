// The rock pool (unified terrain stage 3, docs/terrain/contract.md section 5, docs/terrain/rocks/README.md): 64 base shapes every world shares and 32 of each world's own look, each a lump built on
// the cube-face lattice (cubesphere.js faceDir: the tangent warp the patches and the scatter use), so a shape is one radius a lattice vertex and nothing else. The card reads the same radii from a
// table and works the vertices out with the same mapping (gpu-rock-pool-glsl.js), so the triangles the rover touches (scatter.js rockRadius) are the ones drawn. Nothing is stored per rock: an
// instance is a shape, a size, a turn about its up, the slope's lean and a depth sunk into the ground (scatter.js instanceAt). Generated, not stored: a shape is a parameter set (KINDS, LOOKS) run
// by the code here; tools/blender/rock_pool_preview.py shows the same shapes in Blender from `node tools/rock-pool-export.mjs`. Pure: no DOM.
//
// A shape's radius along a unit direction d (local meters at unit size: x east, y north, z up) is an ellipsoid's, cut by planes (fracture faces, joints, a bed under it; a soft minimum keeps
// the edges a little worn), times a low noise (lumps and dents). The LODs sample the same function on coarser lattices: N = 5, 3, 2, 1 cells along a face's edge (300, 108, 48, 12 triangles: the
// middle one 36% of the finest), and each knows how far it strays from the finest (LOD error, in units of the shape's reach), so a LOD is drawn only where that is under half a pixel.
import { faceDir, dirToFace } from './cubesphere.js';

/** Cells along a face's edge for each LOD, finest first. */
export const LOD_N = [5, 3, 2, 1];
/** Vertices (radii) a LOD holds: six faces of (N + 1)^2, edges repeated (a face's own corners: the card works each face alone). */
export const lodVerts = (N) => 6 * (N + 1) * (N + 1);
/** Triangles a LOD has: two a cell. */
export const lodTris = (N) => 12 * N * N;
/** Where each LOD's radii start in a shape's row (floats). */
export const LOD_OFF = LOD_N.reduce((a, N, k) => (a.push(k ? a[k - 1] + lodVerts(LOD_N[k - 1]) : 0), a), []);
/** Floats a shape's radii take. */
export const RADII = LOD_OFF[LOD_N.length - 1] + lodVerts(LOD_N[LOD_N.length - 1]);
/** The pool's size: base shapes (every world's), then the world's own. */
export const POOL_BASE = 64, POOL_WORLD = 32, POOL_N = POOL_BASE + POOL_WORLD;

/** An integer hash, 0..1 (murmur3's finisher, as scatter.js cellHash). */
export function phash(a, b, c, k = 0) {
  let h = Math.imul(a | 0, 0xcc9e2d51) ^ Math.imul(b | 0, 0x1b873593) ^ Math.imul((c + Math.imul(k, 0x9e3779b9)) | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise in 3D (-1..1), smooth, from integer corners. */
export function vnoise(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const c = (i, j, k) => phash(xi + i, yi + j, (zi + k) * 7919 + seed, 3);
  const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * sx, x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * sx, x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * sx, x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * sx;
  const y0 = x00 + (x10 - x00) * sy, y1 = x01 + (x11 - x01) * sy;
  return (y0 + (y1 - y0) * sz) * 2 - 1;
}

/**
 * The kinds of rock, as parameter sets (ranges drawn per shape): axes (x, y, z half-axes before the reach is made 1), cuts (how many fracture planes, and how deep: the share of the ellipsoid's
 * support), joint (0..1: how much the cuts' normals keep to the shape's own axes, a jointed block's), bed (a flat bottom: the share of the height), soft (the soft minimum's width: worn
 * edges), noise (lumps) and its frequency, strata (horizontal steps: a bedded outcrop's), and the sizes (m, the reach) a layer gives it.
 */
export const KINDS = {
  pebble: { axes: [[1, 1], [0.7, 1], [0.45, 0.75]], cuts: [2, 5], depth: [0.75, 0.95], joint: 0, bed: 0, soft: 0.14, noise: 0.05, freq: 1.6, strata: 0 },
  cobble: { axes: [[1, 1], [0.65, 1], [0.45, 0.8]], cuts: [4, 7], depth: [0.7, 0.93], joint: 0.1, bed: 0.15, soft: 0.07, noise: 0.06, freq: 1.8, strata: 0 },
  boulder: { axes: [[1, 1], [0.6, 1], [0.5, 0.9]], cuts: [6, 11], depth: [0.62, 0.92], joint: 0.2, bed: 0.25, soft: 0.035, noise: 0.08, freq: 2.0, strata: 0 },
  slab: { axes: [[1, 1], [0.55, 0.9], [0.22, 0.38]], cuts: [5, 8], depth: [0.7, 0.95], joint: 0.5, bed: 0.45, soft: 0.025, noise: 0.05, freq: 2.2, strata: 0 },
  block: { axes: [[1, 1], [0.75, 1], [0.65, 1]], cuts: [8, 12], depth: [0.6, 0.85], joint: 0.85, bed: 0.4, soft: 0.018, noise: 0.05, freq: 2.4, strata: 0 },
  outcrop: { axes: [[1, 1], [0.5, 0.85], [0.55, 1.1]], cuts: [9, 14], depth: [0.58, 0.88], joint: 0.6, bed: 0.5, soft: 0.022, noise: 0.1, freq: 2.0, strata: 0.08 },
  cliff: { axes: [[1, 1], [0.4, 0.65], [0.9, 1.35]], cuts: [8, 12], depth: [0.6, 0.9], joint: 0.75, bed: 0.55, soft: 0.02, noise: 0.08, freq: 2.2, strata: 0.06 },
};
/** The base pool's mix: how many shapes of each kind (64). */
export const BASE_MIX = [['pebble', 10], ['cobble', 12], ['boulder', 16], ['slab', 8], ['block', 8], ['outcrop', 6], ['cliff', 4]];
/** A world's own 32, by kind. */
export const WORLD_MIX = [['pebble', 4], ['cobble', 6], ['boulder', 8], ['slab', 4], ['block', 4], ['outcrop', 4], ['cliff', 2]];

/**
 * The per-planet looks: how a world's own shapes differ (soft x, noise x, cuts +, depth +, a flatter or taller body) and what the card's surface detail does (gpu-rock-pool-glsl.js LOOK: 0 plain
 * rock, 1 regolith (rounded by micrometeorites, dust on every top), 2 basalt and lava rock (vesicles, jagged, dark), 3 ice (smooth, glassy, pale blue, frost in the cracks), 4 bedded sediment
 * (strata bands, joints), 5 the iron-oxide rock of a Mars (ventifact facets, rust and dust)).
 */
export const LOOKS = {
  plain: { id: 0, soft: 1, noise: 1, cuts: 0, depth: 0, flat: 1 },
  regolith: { id: 1, soft: 2.2, noise: 0.7, cuts: -1, depth: 0.03, flat: 0.9 },
  basalt: { id: 2, soft: 0.6, noise: 1.8, cuts: 2, depth: -0.04, flat: 1 },
  ice: { id: 3, soft: 2.8, noise: 0.5, cuts: -2, depth: 0.05, flat: 0.85 },
  sediment: { id: 4, soft: 0.8, noise: 0.8, cuts: 1, depth: 0, flat: 0.8 },
  iron: { id: 5, soft: 0.7, noise: 1.1, cuts: 2, depth: -0.02, flat: 0.95 },
};
/** A world's look from what it is (its type, its air, its heat and fire, a Mars by its id). */
export function lookOf(body) {
  const b = (body && body.b) || {}, type = b.type || 'rocky';
  if (type === 'icy' || type === 'ammonia') return 'ice';
  if ((b.tempK || body.tempK || 0) > 600 || ((b.volcanism || body.volcanism) && type !== 'earth_like')) return 'basalt';
  if (b.id === 'mars' || b.authored === 'mars') return 'iron';
  if (type === 'earth_like') return 'sediment';
  if (!body.atmosphere) return 'regolith';
  return 'plain';
}

/** A shape's radius function (unit directions in, a radius out) from its parameters. */
function radiusFn(P) {
  const { ax, ay, az, cuts, soft, noise, freq, seed, strata } = P;
  return (dx, dy, dz) => {
    const e = 1 / Math.sqrt((dx / ax) ** 2 + (dy / ay) ** 2 + (dz / az) ** 2);
    // (the soft minimum of the ellipsoid and the planes in front of the direction: exp of the shortfall, so a far plane costs nothing)
    let s = 1;
    for (const c of cuts) {
      const nd = c.n[0] * dx + c.n[1] * dy + c.n[2] * dz;
      if (nd <= 1e-6) continue;
      const t = c.h / nd;
      if (t < e * 3) s += Math.exp((e - t) / (soft * e));
    }
    let r = e - soft * e * Math.log(s);
    if (strata > 0) { const z = r * dz, q = z / (az * 0.32); r *= 1 - strata * Math.abs(q - Math.round(q)) * (0.6 + 0.4 * Math.abs(dz) ** 0.5) * (1 - Math.abs(dz)); }
    const nz = vnoise(dx * freq + 11.3, dy * freq + 5.1, dz * freq + 2.7, seed) + 0.45 * vnoise(dx * freq * 2.3 + 1.9, dy * freq * 2.3 + 7.7, dz * freq * 2.3 + 3.3, seed + 1);
    return r * (1 + noise * nz);
  };
}

/** The parameters of one shape of a kind, from its seed and a look. */
export function shapeParams(kind, seed, look = 'plain') {
  const K = KINDS[kind], L = LOOKS[look] || LOOKS.plain, h = (k) => phash(seed, k, 0x2c1b, 5), rng = ([a, b], k) => a + (b - a) * h(k);
  const ax = rng(K.axes[0], 1), ay = rng(K.axes[1], 2), az = rng(K.axes[2], 3) * L.flat;
  const nCut = Math.max(1, Math.round(rng(K.cuts, 4)) + L.cuts), cuts = [];
  // (a jointed rock's cuts keep near its own axes, a fractured one's go any way; a bed flattens its foot)
  const axesN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]];
  for (let k = 0; k < nCut; k++) {
    let n = [h(10 + k * 3) * 2 - 1, h(11 + k * 3) * 2 - 1, (h(12 + k * 3) * 2 - 1) * 0.8 + 0.2];
    if (h(60 + k) < K.joint) { const a = axesN[Math.floor(h(70 + k) * axesN.length)]; n = [a[0] + (n[0]) * 0.18, a[1] + n[1] * 0.18, a[2] + n[2] * 0.18]; }
    const l = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    const sup = Math.sqrt((ax * n[0]) ** 2 + (ay * n[1]) ** 2 + (az * n[2]) ** 2);
    cuts.push({ n, h: sup * Math.min(0.99, rng(K.depth, 90 + k) + L.depth) });
  }
  if (K.bed > 0) cuts.push({ n: [0, 0, -1], h: az * (1 - K.bed * (0.6 + 0.4 * h(99))) });
  return { kind, look, seed, ax, ay, az, cuts, soft: K.soft * L.soft, noise: K.noise * L.noise, freq: K.freq, strata: K.strata };
}

/** The unit direction of a lattice vertex (face f, i, j of N), into out: cubesphere.js's tangent warp. */
export const latticeDir = (f, i, j, N, out = [0, 0, 0]) => faceDir(f, -1 + (2 * i) / N, -1 + (2 * j) / N, out);
/** A LOD's triangle t as three vertex indices (each f (N+1)^2 + j (N+1) + i): a face's cells in rows, each split a, b, c and a, c, d. The card's vertex shader does the same sums. */
export function lodTri(N, t) {
  const per = 2 * N * N, f = Math.floor(t / per), r = t - f * per, cell = r >> 1, i = cell % N, j = Math.floor(cell / N), M = N + 1, o = f * M * M;
  const a = o + j * M + i, b = a + 1, c = a + M + 1, d = a + M;
  return r & 1 ? [a, c, d] : [a, b, c];
}

/** The radial distance at which the line out from the middle along d meets a LOD's mesh (V: its vertices, flat x, y, z), or 0 where it misses (it never does on a closed lump). */
export function meshRadius(N, V, d) {
  const { f, u, v } = dirToFace(d), i0 = Math.min(N - 1, Math.max(0, Math.floor(((u + 1) / 2) * N))), j0 = Math.min(N - 1, Math.max(0, Math.floor(((v + 1) / 2) * N)));
  let best = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const i = i0 + di, j = j0 + dj;
    if (i < 0 || j < 0 || i >= N || j >= N) continue;
    const base = 2 * ((f * N + j) * N + i);
    for (let t = base; t <= base + 1; t++) {
      const [a, b, c] = lodTri(N, t), A = a * 3, B = b * 3, C = c * 3;
      const e1x = V[B] - V[A], e1y = V[B + 1] - V[A + 1], e1z = V[B + 2] - V[A + 2], e2x = V[C] - V[A], e2y = V[C + 1] - V[A + 1], e2z = V[C + 2] - V[A + 2];
      const hx = d[1] * e2z - d[2] * e2y, hy = d[2] * e2x - d[0] * e2z, hz = d[0] * e2y - d[1] * e2x, det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-14) continue;
      const sx = -V[A], sy = -V[A + 1], sz = -V[A + 2], uu = (sx * hx + sy * hy + sz * hz) / det;
      if (uu < -1e-9 || uu > 1 + 1e-9) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, vv = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (vv < -1e-9 || uu + vv > 1 + 1e-9) continue;
      const t2 = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t2 > best) best = t2;
    }
    if (best > 0) return best;
  }
  return best;
}
/** A LOD's vertices flat (x, y, z at the radii given). */
function flatVerts(N, r) {
  const V = new Float64Array(lodVerts(N) * 3), d = [0, 0, 0];
  for (let f = 0, k = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++, k++) { latticeDir(f, i, j, N, d); V[k * 3] = d[0] * r[k]; V[k * 3 + 1] = d[1] * r[k]; V[k * 3 + 2] = d[2] * r[k]; }
  return V;
}

/**
 * A shape built: { kind, look, seed, radii (Float64Array RADII: every LOD's, LOD_OFF), err ([0, e1, e2, e3]: how far each LOD strays from the finest, in reaches), zMin, zMax (its foot and top at
 * unit reach), reach 1 } at unit reach (the widest a vertex of the finest LOD stands from its up axis).
 */
export function buildShape(P) {
  const fn = radiusFn(P), radii = new Float64Array(RADII), d = [0, 0, 0];
  LOD_N.forEach((N, k) => {
    const o = LOD_OFF[k];
    for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { latticeDir(f, i, j, N, d); radii[o + (f * (N + 1) + j) * (N + 1) + i] = fn(d[0], d[1], d[2]); }
  });
  // made to unit reach (the finest LOD's widest vertex from the up axis), its foot and top
  let reach = 0, zMin = Infinity, zMax = -Infinity;
  { const N = LOD_N[0]; for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { latticeDir(f, i, j, N, d); const r = radii[(f * (N + 1) + j) * (N + 1) + i]; reach = Math.max(reach, r * Math.hypot(d[0], d[1])); zMin = Math.min(zMin, r * d[2]); zMax = Math.max(zMax, r * d[2]); } }
  for (let k = 0; k < RADII; k++) radii[k] /= reach;
  const S = { kind: P.kind, look: P.look, seed: P.seed, radii, zMin: zMin / reach, zMax: zMax / reach, reach: 1, err: [0] };
  // each coarser LOD's error: the most either mesh strays from the other along the lines out from the middle, sampled at both's vertices
  const fine = radii.subarray(0, lodVerts(LOD_N[0])), Vf = flatVerts(LOD_N[0], fine);
  for (let k = 1; k < LOD_N.length; k++) {
    const N = LOD_N[k], r = radii.subarray(LOD_OFF[k], LOD_OFF[k] + lodVerts(N)), Vk = flatVerts(N, r);
    let e = 0;
    for (const [NN, rr, other, ON] of [[LOD_N[0], fine, Vk, N], [N, r, Vf, LOD_N[0]]]) for (let f = 0; f < 6; f++) for (let j = 0; j <= NN; j++) for (let i = 0; i <= NN; i++) {
      latticeDir(f, i, j, NN, d); const m = meshRadius(ON, other, d);
      if (m > 0) e = Math.max(e, Math.abs(m - rr[(f * (NN + 1) + j) * (NN + 1) + i]));
    }
    S.err.push(e);
  }
  return S;
}

/** A LOD's vertices at unit reach: [[x, y, z] ...] (lodVerts(N) of them). */
export function shapeVerts(S, k) {
  const N = LOD_N[k], o = LOD_OFF[k], out = [], d = [0, 0, 0];
  for (let f = 0; f < 6; f++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { latticeDir(f, i, j, N, d); const r = S.radii[o + (f * (N + 1) + j) * (N + 1) + i]; out.push([d[0] * r, d[1] * r, d[2] * r]); }
  return out;
}
/** A LOD's triangles (vertex indices of shapeVerts), each wound outward. */
export function shapeTris(k) {
  const N = LOD_N[k], out = [];
  for (let t = 0; t < lodTris(N); t++) out.push(lodTri(N, t));
  return out;
}
const TRIS_OF = LOD_N.map((N, k) => shapeTris(k));
export const trisOf = (k) => TRIS_OF[k];

const BASE_SEED = 0x51ab0c;
let BASE = null;
/** The 64 base shapes (every world's), made once. */
export function basePool() {
  if (BASE) return BASE;
  BASE = [];
  for (const [kind, n] of BASE_MIX) for (let k = 0; k < n; k++) BASE.push(buildShape(shapeParams(kind, (BASE_SEED + BASE.length * 7919) | 0, 'plain')));
  return BASE;
}
/** A world's pool: { key, look, shapes (POOL_N: the base's 64, then the world's 32 of its look), byKind: { kind: [index ...] } }, made once a world (kept on the body). */
export function poolOf(body) {
  const look = lookOf(body), key = `${body.seed | 0}:${look}`;
  if (body._rockPool && body._rockPool.key === key) return body._rockPool;
  const shapes = basePool().slice(), own = [];
  for (const [kind, n] of WORLD_MIX) for (let k = 0; k < n; k++) own.push(buildShape(shapeParams(kind, ((body.seed | 0) ^ 0x6d2b79f5) + own.length * 104729, look)));
  shapes.push(...own);
  const byKind = {};
  shapes.forEach((S, i) => { (byKind[S.kind] ??= []).push(i); });
  return (body._rockPool = { key, look, lookId: LOOKS[look].id, shapes, byKind });
}

/** Which kinds a layer's rocks are, with weights. */
export const LAYER_KINDS = {
  pebble: [['pebble', 0.7], ['cobble', 0.3]],
  stone: [['cobble', 0.5], ['pebble', 0.2], ['slab', 0.15], ['boulder', 0.15]],
  boulder: [['boulder', 0.55], ['block', 0.2], ['slab', 0.25]],
  outcrop: [['outcrop', 0.5], ['cliff', 0.3], ['block', 0.2]],
};
/** A layer's sizes (m: the reach), from its draw u: a power law (many small, few large). */
export const LAYER_SIZE = { pebble: [0.04, 0.16, 1.6], stone: [0.18, 0.75, 1.4], boulder: [1.0, 7.0, 2.2], outcrop: [4.0, 16.0, 1.6] };
/** The shape (index into the pool), size (m), turn (rad) and sinking (a share of its height) of an instance from its draws (0..1). The world's own shapes come up a third of the time. */
export function pickShape(pool, layer, u1, u2, u3, u4) {
  const kinds = LAYER_KINDS[layer] || LAYER_KINDS.boulder;
  let acc = 0, kind = kinds[kinds.length - 1][0];
  for (const [k, w] of kinds) { acc += w; if (u1 < acc) { kind = k; break; } }
  const list = pool.byKind[kind], own = list.filter((i) => i >= POOL_BASE), base = list.filter((i) => i < POOL_BASE);
  const from = own.length && u2 < 1 / 3 ? own : base, idx = from[Math.min(from.length - 1, Math.floor(((u2 * 3) % 1) * from.length))];
  const [a, b, p] = LAYER_SIZE[layer] || LAYER_SIZE.boulder, s = a + (b - a) * u3 ** p;
  const bury = layer === 'outcrop' ? 0.3 + 0.25 * u4 : layer === 'pebble' ? 0.2 + 0.25 * u4 : 0.1 + 0.25 * u4;
  return { idx, kind, s, yaw: ((u4 * 7.31) % 1) * Math.PI * 2, bury };
}

/**
 * The LOD plan of one rock: { lod, other, t } (other and t only inside a crossfade band: the finer `lod` by the share t of a screen-door dither, the coarser by the rest). A LOD k is drawn alone only
 * where it strays from the finest by under HALF_PX * (1 - BAND) of a pixel, and none is drawn where it strays by more than HALF_PX: errM (the shape's err times its size, m), dist (m), focal (px
 * of the actual picture: the render scale is in it).
 */
export const HALF_PX = 0.5, BAND = 0.3;
export function lodPlan(err, size, dist, focal) {
  const px = (e) => (e * size * focal) / Math.max(0.01, dist);
  for (let k = err.length - 1; k >= 1; k--) {
    const e = px(err[k]);
    if (e <= HALF_PX * (1 - BAND)) return { lod: k };
    if (e < HALF_PX) { const s = (HALF_PX - e) / (HALF_PX * BAND), t = s * s * (3 - 2 * s); return { lod: k - 1, other: k, t: 1 - t }; }
  }
  return { lod: 0 };
}
