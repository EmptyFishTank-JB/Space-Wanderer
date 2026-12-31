// The space rocks of rings, belts and resource sites (docs/ring-rocks/README.md): a pool of SHAPES shapes, made in code from parameter sets the way the ground's
// rock pool is (rock-pool.js), each a radius along every vertex of a cube-face lattice, so the card works the vertices out from a table and nothing per rock is stored.
// The kinds are what the small bodies of the solar system look like up close: lumpy potatoes (Phobos, Eros), elongated ones (Itokawa's long axis, 'Oumuamua's
// cigar), contact binaries (Arrokoth, 67P, Itokawa's head and body), shards (fresh collisional fragments: flat planes, sharp edges) and rubble piles (Bennu,
// Ryugu: boulders held loosely together), each with big craters (a bowl and a raised rim) in the geometry and the small ones in the card's shading. A second
// number a vertex is its cavity (how far it lies under the shape before the craters and the lumps): fine regolith gathers there and frost lingers.
//
// LODs: the same function on N = 12, 6, 3, 1 cells along a face's edge (1,728, 432, 108 and 12 triangles; the finest only up close), each knowing how far it strays from the finest in units of
// the shape's reach (err), so a LOD is drawn only where that is under half a pixel (rock-pool.js lodPlan, with its dithered band: no popping).
// tools/ring-rock-export.mjs writes the pool as JSON for the Blender preview (tools/blender/ring_rocks/ring_rocks_preview.py). Pure: no DOM.
import { faceDir } from './cubesphere.js';
import { phash, vnoise } from './rock-pool.js';

/** Cells along a face's edge for each LOD, finest first. */
export const LOD_N = [12, 6, 3, 1];
/** Vertices a LOD holds: six faces of (N + 1)^2 (each face's own edges: the card works a face alone). */
export const lodVerts = (N) => 6 * (N + 1) * (N + 1);
/** Triangles a LOD has: two a cell. */
export const lodTris = (N) => 12 * N * N;
/** Where each LOD's vertices start in a shape's row. */
export const LOD_OFF = LOD_N.reduce((a, N, k) => (a.push(k ? a[k - 1] + lodVerts(LOD_N[k - 1]) : 0), a), []);
/** Vertices a shape's row holds (all its LODs). */
export const VERTS = LOD_OFF[LOD_N.length - 1] + lodVerts(LOD_N[LOD_N.length - 1]);
/** The pool's size. */
export const SHAPES = 64;

/**
 * The kinds of space rock (ranges drawn per shape): axes (half-axes before the reach is made 1), noise (lumps) and its frequency, craters (how many big ones, and
 * their angular radius in radians), lobes (a contact binary's second lobe: its size and how far the two centers are apart), cuts (a shard's planes), balls (a
 * rubble pile's boulders) and the share of the pool each kind takes.
 */
export const KINDS = {
  potato: { n: 22, axes: [[1, 1], [0.62, 0.92], [0.45, 0.78]], noise: [0.08, 0.16], freq: [1.2, 2.0], craters: [2, 6], crR: [0.22, 0.6] },
  elongated: { n: 10, axes: [[1, 1], [0.34, 0.55], [0.28, 0.5]], noise: [0.06, 0.12], freq: [1.4, 2.2], craters: [1, 4], crR: [0.18, 0.4] },
  binary: { n: 9, axes: [[1, 1], [0.75, 0.95], [0.65, 0.9]], lobe: [0.5, 0.9], gap: [0.8, 0.94], noise: [0.05, 0.1], freq: [1.4, 2.2], craters: [1, 3], crR: [0.18, 0.35] },
  shard: { n: 11, axes: [[1, 1], [0.5, 0.8], [0.25, 0.5]], cuts: [7, 12], noise: [0.02, 0.05], freq: [2.0, 3.0], craters: [0, 1], crR: [0.15, 0.3] },
  rubble: { n: 12, axes: [[1, 1], [0.7, 0.95], [0.6, 0.9]], balls: [7, 15], noise: [0.04, 0.08], freq: [2.4, 3.4], craters: [0, 2], crR: [0.2, 0.4] },
};
export const KIND_IDS = { potato: 0, elongated: 1, binary: 2, shard: 3, rubble: 4 };
const KIND_LIST = Object.entries(KINDS).flatMap(([k, K]) => Array.from({ length: K.n }, () => k));
if (KIND_LIST.length !== SHAPES) throw new Error(`ring-rock-shapes: the kinds make ${KIND_LIST.length} shapes, not ${SHAPES}`);
/** The kind of the pool's shape i. */
export const kindOf = (i) => KIND_LIST[((i % SHAPES) + SHAPES) % SHAPES];

const lerp = (a, b, t) => a + (b - a) * t;
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A unit vector from two hashes (uniform on the sphere). */
const unitOf = (u, v) => { const z = 2 * u - 1, a = v * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - z * z)); return [s * Math.cos(a), s * Math.sin(a), z]; };
/** The far root of the ray from the origin along d (unit) with a sphere at c of radius r, or -1 where it misses. */
function farHit(d, c, r) {
  const b = dot(d, c), q = b * b - (dot(c, c) - r * r);
  if (q < 0) return -1;
  return b + Math.sqrt(q);
}
/** A smooth maximum (the neck of a contact binary, the gravel between a rubble pile's boulders). */
const smax = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (a - b)) / k)); return lerp(b, a, h) + k * h * (1 - h); };
const smin = (a, b, k) => -smax(-a, -b, k);

/**
 * Shape i's parameters (deterministic from i and the pool's seed): { kind, ax (half-axes), noise, freq, seed, craters: [{ c (unit), a (rad), depth }], lobe?, cuts?, balls? }.
 */
export function shapeParams(i, seed = 0) {
  const kind = kindOf(i), K = KINDS[kind], H = (k) => phash(i, seed, 911, k), R = (rng, k) => lerp(rng[0], rng[1], H(k));
  const ax = [R(K.axes[0], 1), R(K.axes[1], 2), R(K.axes[2], 3)];
  const P = { i, kind, kindId: KIND_IDS[kind], ax, noise: R(K.noise, 4), freq: R(K.freq, 5), seed: (Math.floor(H(6) * 65535) + i * 131) | 0, craters: [] };
  const nc = Math.floor(R(K.craters, 7) + 0.5);
  for (let c = 0; c < nc; c++) P.craters.push({ c: unitOf(H(20 + c * 3), H(21 + c * 3)), a: R(K.crR, 22 + c * 3), depth: 0.05 + 0.1 * H(60 + c) });
  if (kind === 'binary') { P.lobe = R(K.lobe, 8); P.gap = R(K.gap, 9); P.neck = 0.02 + 0.05 * H(10); }
  if (kind === 'shard') {
    const n = Math.floor(R(K.cuts, 11) + 0.5);
    P.cuts = Array.from({ length: n }, (_, k) => ({ n: unitOf(H(100 + k * 2), H(101 + k * 2)), h: 0.42 + 0.45 * H(140 + k) }));
  }
  if (kind === 'rubble') {
    const n = Math.floor(R(K.balls, 12) + 0.5);
    P.balls = Array.from({ length: n }, (_, k) => { const d = unitOf(H(200 + k * 3), H(201 + k * 3)), off = 0.38 + 0.3 * H(202 + k * 3); return { c: [d[0] * off, d[1] * off, d[2] * off], r: 0.22 + 0.24 * H(260 + k) }; });
  }
  return P;
}

/**
 * The shape's radius along unit direction d (in its own frame, before the reach is made 1) and its cavity: { r, base, cav }. base: the body before the craters and
 * the lumps; cav: how far r lies under it (0..1, in tenths of the reach).
 */
export function shapeRadius(P, d) {
  const [ax, ay, az] = P.ax;
  // the ellipsoid's radius along d
  const ell = 1 / Math.sqrt((d[0] / ax) ** 2 + (d[1] / ay) ** 2 + (d[2] / az) ** 2);
  let base = ell;
  if (P.kind === 'binary') {
    // two lobes along x touching at a neck: the far hit of the ray with either (each an ellipsoid squashed as the shape is), smoothly joined
    const s = [d[0] / ax, d[1] / ay, d[2] / az], ls = Math.hypot(s[0], s[1], s[2]), u = [s[0] / ls, s[1] / ls, s[2] / ls];
    // (the two lobes' middles (rA + rB) gap apart, the origin at the neck between them: the bigger lobe holds it, so every ray out meets the body)
    const rA = 0.5, rB = 0.5 * P.lobe, S2 = (rA + rB) * P.gap, cA = [S2 * (rB / (rA + rB)) * 0.9, 0, 0], cB = [cA[0] - S2, 0, 0];
    const hA = farHit(u, cA, rA), hB = farHit(u, cB, rB);
    const h = smax(hA < 0 ? 0.2 : hA, hB < 0 ? 0.2 : hB, P.neck);
    base = Math.max(0.15, h) / ls;
  } else if (P.kind === 'shard') {
    // the nearest of its fracture planes (each h out along its normal) where the ray meets it, held inside the ellipsoid
    let r = ell;
    for (const c of P.cuts) {
      const dn = dot(d, c.n);
      if (dn <= 1e-3) continue;
      const sup = Math.hypot(c.n[0] * ax, c.n[1] * ay, c.n[2] * az); // (the ellipsoid's reach along the plane's normal: the cut is a share of it)
      r = smin(r, (c.h * sup) / dn, 0.012);
    }
    base = Math.max(0.12, r);
  } else if (P.kind === 'rubble') {
    // a core and the boulders round it: the farthest of them along the ray, the gaps between filled with gravel (a smooth max)
    const s = [d[0] / ax, d[1] / ay, d[2] / az], ls = Math.hypot(s[0], s[1], s[2]), u = [s[0] / ls, s[1] / ls, s[2] / ls];
    let r = 0.5;
    for (const b of P.balls) { const h = farHit(u, b.c, b.r); if (h > 0) r = smax(r, h, 0.04); }
    base = r / ls;
  }
  // lumps: two octaves of value noise
  const f = P.freq, n = vnoise(d[0] * f + 7, d[1] * f, d[2] * f, P.seed) * 0.7 + vnoise(d[0] * f * 2.3, d[1] * f * 2.3 + 3, d[2] * f * 2.3, P.seed + 1) * 0.3;
  let r = base * (1 + P.noise * n);
  // the big craters: a bowl and a raised rim
  for (const c of P.craters) {
    const t = Math.acos(Math.max(-1, Math.min(1, dot(d, c.c)))) / c.a;
    if (t < 1) r *= 1 - c.depth * (1 - t * t);
    else if (t < 1.6) r *= 1 + c.depth * 0.3 * Math.exp(-(((t - 1.08) / 0.18) ** 2));
  }
  return { r, base, cav: Math.max(0, Math.min(1, (base - r) / (0.1 * base))) };
}

/** The lattice direction of vertex k of a LOD with N cells along a face's edge (k = f (N+1)^2 + j (N+1) + i). */
export function latticeDir(N, k, out = [0, 0, 0]) {
  const M = N + 1, f = Math.floor(k / (M * M)), q = k - f * M * M, j = Math.floor(q / M), i = q - j * M;
  return faceDir(f, -1 + (2 * i) / N, -1 + (2 * j) / N, out);
}
/** The three vertices (lattice numbers) of triangle t of a LOD with N cells (rock-pool.js lodTri's split). */
export function lodTri(N, t) {
  const per = 2 * N * N, f = Math.floor(t / per), r = t - f * per, cell = r >> 1, i = cell % N, j = Math.floor(cell / N), M = N + 1, o = f * M * M;
  const a = o + j * M + i;
  return r & 1 ? [a, a + M + 1, a + M] : [a, a + 1, a + M + 1];
}

/**
 * A shape made: { i, kind, kindId, radii: Float32Array(VERTS), cav: Float32Array(VERTS), err: [per LOD, in units of the reach; 0 for the finest], axes (the
 * bounding half-extents after the reach is made 1) }. Every radius is over the shape's reach (its farthest vertex), so a rock of size s is s across its reach.
 */
export function makeShape(i, seed = 0) {
  const P = shapeParams(i, seed), radii = new Float32Array(VERTS), cav = new Float32Array(VERTS), d = [0, 0, 0];
  let reach = 0;
  LOD_N.forEach((N, l) => {
    for (let k = 0; k < lodVerts(N); k++) {
      latticeDir(N, k, d);
      const s = shapeRadius(P, d);
      radii[LOD_OFF[l] + k] = s.r; cav[LOD_OFF[l] + k] = s.cav;
      if (l === 0) reach = Math.max(reach, s.r);
    }
  });
  for (let k = 0; k < VERTS; k++) radii[k] /= reach;
  // how far each LOD strays from the finest: at the finest's vertices, the radius the coarser lattice's flat triangles give there, the largest difference
  const err = LOD_N.map((N, l) => (l === 0 ? 0 : lodError(radii, l)));
  const ext = [0, 0, 0];
  for (let k = 0; k < lodVerts(LOD_N[0]); k++) { latticeDir(LOD_N[0], k, d); for (let a = 0; a < 3; a++) ext[a] = Math.max(ext[a], Math.abs(d[a] * radii[k])); }
  return { i, kind: P.kind, kindId: P.kindId, radii, cav, err, axes: ext, params: P };
}
/** How far LOD l of a shape's radii strays from LOD 0 (units of the reach): the radial gap at the finest lattice's vertices to the coarse triangle under each. */
function lodError(radii, l) {
  const Nf = LOD_N[0], N = LOD_N[l], ratio = Nf / N, Mf = Nf + 1, M = N + 1, d = [0, 0, 0];
  let worst = 0;
  for (let f = 0; f < 6; f++) for (let j = 0; j <= Nf; j++) for (let i = 0; i <= Nf; i++) {
    const rf = radii[LOD_OFF[0] + f * Mf * Mf + j * Mf + i];
    // the coarse cell and the place in it (bilinear on the cell's corners: close enough to the two flat triangles for a bound)
    const ci = Math.min(N - 1, Math.floor(i / ratio)), cj = Math.min(N - 1, Math.floor(j / ratio)), u = i / ratio - ci, v = j / ratio - cj;
    const at = (a, b) => radii[LOD_OFF[l] + f * M * M + (cj + b) * M + (ci + a)];
    const rc = (1 - u) * (1 - v) * at(0, 0) + u * (1 - v) * at(1, 0) + (1 - u) * v * at(0, 1) + u * v * at(1, 1);
    // a flat facet between lattice points also cuts inside the sphere of that radius: the chord's sag (worse on the coarse lattice)
    const sag = rc * (1 - Math.cos(Math.PI / 4 / N));
    worst = Math.max(worst, Math.abs(rf - rc) + sag);
    void d;
  }
  return worst;
}

const pools = new Map(), partial = new Map();
/** The pool for a seed (made once, at once: 0.2 s on a fast processor; the game makes it a shape at a time behind the loading screen, poolSteps): { seed, shapes: [makeShape ...] }. */
export function ringRockPool(seed = 0) {
  let P = pools.get(seed);
  if (!P) { for (const _ of poolSteps(seed)) void _; P = pools.get(seed); }
  return P;
}
/** The pool if it is made, else null (never makes it: the frame that would draw it waits, poolSteps makes it). */
export const ringRockPoolReady = (seed = 0) => pools.get(seed) || null;
/** The pool made a shape a step (a generator: the loading screen's warm list runs it a step a frame, src/render/warm-list.js); done, the pool is ringRockPool's. */
export function* poolSteps(seed = 0) {
  if (pools.has(seed)) return;
  const list = partial.get(seed) || [];
  partial.set(seed, list);
  while (list.length < SHAPES) { list.push(makeShape(list.length, seed)); if (list.length < SHAPES) yield list.length; }
  pools.set(seed, { seed, shapes: list });
  partial.delete(seed);
}

/**
 * The vertices of LOD l of a shape, flat x, y, z at unit reach (for the tools, the tests and the Blender export). With `tris`, also the triangles (lattice numbers).
 */
export function shapeMesh(S, l = 0) {
  const N = LOD_N[l], n = lodVerts(N), V = new Float32Array(n * 3), d = [0, 0, 0];
  for (let k = 0; k < n; k++) { latticeDir(N, k, d); const r = S.radii[LOD_OFF[l] + k]; V[k * 3] = d[0] * r; V[k * 3 + 1] = d[1] * r; V[k * 3 + 2] = d[2] * r; }
  const T = [];
  for (let t = 0; t < lodTris(N); t++) T.push(lodTri(N, t));
  return { verts: V, tris: T, cav: S.cav.subarray(LOD_OFF[l], LOD_OFF[l] + n) };
}
