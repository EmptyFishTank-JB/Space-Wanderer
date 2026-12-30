// How far a point of a sea is from its shore, from the coast that is drawn and felt (world3d.js wetAt: the plates' own ground under its level, or the map's mask as the world's terrain version draws it), not
// from the coarse map's texels (sea.js shoreDistM, about 100 km a texel on Earth): that put flat, foamy water a half texel off the coast. The waves shoal, wash and the Beetle wades by this distance
// (sea.js shoreDistM, deanDepth).
//
// The distance is to the nearest dry point of a lattice over the world (the cube's faces, one point each SHORE.cell m), half a cell off (the coast lies between a wet point and a dry one), searched out to
// SHORE.reach m: past that the coarse map's distance takes over, smoothly. A lattice point's wet answer is asked once and kept, so the value is a pure function of the place. The card's copy is worked out
// over a square round the eye (shoreRegion, a distance transform: the same values at the same points) and sent as a texture.
import { wetAt } from './world3d.js';
import { versionOf } from './terrain-version.js';

export const SHORE = { cell: 64, reach: 1536 };
/** Where the card's square is re-made round the eye: its side in lattice points, and how far the eye moves (m) before another. */
export const REGION = { n: 256, move: 3000 };

const faceOf = (n) => {
  const a0 = Math.abs(n[0]), a1 = Math.abs(n[1]), a2 = Math.abs(n[2]);
  const i = a0 >= a1 && a0 >= a2 ? 0 : a1 >= a2 ? 1 : 2, s = n[i] < 0 ? 0 : 1, ai = Math.abs(n[i]);
  return { F: i * 2 + s, u: n[(i + 1) % 3] / ai, v: n[(i + 2) % 3] / ai };
};
const dirOn = (F, u, v) => {
  // (the face's axis at +-1 and u, v on the next two, as numbers: one array made, not two; the same sums in the same order)
  const i = F >> 1, s = F & 1 ? 1 : -1, x = i === 0 ? s : i === 1 ? v : u, y = i === 0 ? u : i === 1 ? s : v, z = i === 0 ? v : i === 1 ? u : s;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
/** The lattice's points per face side (a cube face's middle is 2 R across). */
export const latticeN = (body) => Math.max(8, Math.ceil((2 * body.R * 1000) / SHORE.cell));
/** A direction's face and lattice coordinates (fractional). */
export function latticeOf(body, n) {
  const f = faceOf(n), N = latticeN(body);
  return { F: f.F, x: ((f.u + 1) / 2) * N, y: ((f.v + 1) / 2) * N, N };
}

const worlds = new Map();
const keyOf = (body) => `${body.id}:${body.texSeed ?? ''}:${body.R}:${versionOf(body)}`;
function caches(body) {
  const k = keyOf(body);
  let W = worlds.get(k);
  if (!W) { if (worlds.size > 8) worlds.delete(worlds.keys().next().value); worlds.set(k, (W = { wet: Array.from({ length: 6 }, () => new Map()), dist: Array.from({ length: 6 }, () => new Map()), n: 0 })); }
  return W;
}
/** Whether a lattice point is wet (asked once). */
export function wetPoint(body, F, i, j, W = caches(body)) {
  const key = (i + 4096) * 4194304 + (j + 4096), M = W.wet[F];
  let w = M.get(key);
  if (w === undefined) {
    const N = latticeN(body);
    w = wetAt(body, dirOn(F, -1 + (2 * i) / N, -1 + (2 * j) / N));
    M.set(key, w);
    if (++W.n > 600000) { for (const m of W.wet) m.clear(); for (const m of W.dist) m.clear(); W.n = 0; }
  }
  return w;
}
/** A lattice cell's sides (m) at a face point: the gnomonic lattice is finer toward the face's edges. */
function cellSize(body, F, i, j) {
  const N = latticeN(body), Rm = body.R * 1000, at = (a, b) => dirOn(F, -1 + (2 * a) / N, -1 + (2 * b) / N);
  const d = (p, q) => Rm * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  return [d(at(i - 0.5, j), at(i + 0.5, j)), d(at(i, j - 0.5), at(i, j + 0.5))];
}
/** Rings of offsets out to the reach (in cells), nearest first: made once per cell aspect. */
const ringsCache = new Map();
function rings(cx, cy) {
  const key = `${cx.toFixed(1)}:${cy.toFixed(1)}`;
  let R = ringsCache.get(key);
  if (R) return R;
  const list = [], nx = Math.ceil(SHORE.reach / cx) + 1, ny = Math.ceil(SHORE.reach / cy) + 1;
  for (let dj = -ny; dj <= ny; dj++) for (let di = -nx; di <= nx; di++) { const d = Math.hypot(di * cx, dj * cy); if (d <= SHORE.reach) list.push([di, dj, d]); }
  list.sort((a, b) => a[2] - b[2]);
  if (ringsCache.size > 64) ringsCache.clear();
  ringsCache.set(key, (R = list));
  return R;
}
/** The distance (m) from a lattice point to the shore: 0 where it is dry, SHORE.reach where no dry point is that near. */
export function distPoint(body, F, i, j, W = caches(body)) {
  const key = (i + 4096) * 4194304 + (j + 4096), M = W.dist[F];
  let d = M.get(key);
  if (d !== undefined) return d;
  if (!wetPoint(body, F, i, j, W)) d = 0;
  else {
    const [cx, cy] = cellSize(body, F, i, j);
    d = SHORE.reach;
    for (const [di, dj, r] of rings(Math.round(cx), Math.round(cy))) if ((di || dj) && !wetPoint(body, F, i + di, j + dj, W)) { d = Math.max(0, r - 0.5 * Math.min(cx, cy)); break; }
  }
  M.set(key, d);
  return d;
}
/** The distance (m) from a direction to the shore, bilinear between the lattice's points (SHORE.reach where none is that near). */
export function shoreNearM(body, n) {
  const L = latticeOf(body, n), i = Math.floor(L.x), j = Math.floor(L.y), a = L.x - i, b = L.y - j, W = caches(body);
  return (distPoint(body, L.F, i, j, W) * (1 - a) + distPoint(body, L.F, i + 1, j, W) * a) * (1 - b) + (distPoint(body, L.F, i, j + 1, W) * (1 - a) + distPoint(body, L.F, i + 1, j + 1, W) * a) * b;
}

// ───────── the card's square ─────────
/** A 1-D squared distance transform (Felzenszwalb and Huttenlocher) of f along n samples spaced h apart, into d. */
function dt1(f, n, h, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  const at = (q) => q * h;
  for (let q = 1; q < n; q++) {
    if (f[q] === Infinity) continue;
    let s;
    for (;;) {
      const p = v[k];
      s = f[p] === Infinity ? -Infinity : (f[q] + at(q) ** 2 - (f[p] + at(p) ** 2)) / (2 * h * (q - p));
      if (s <= z[k]) { if (k === 0) break; k--; continue; }
      break;
    }
    if (f[v[k]] === Infinity) v[k] = q;
    else { k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < at(q)) k++;
    d[q] = (at(q) - at(v[k])) ** 2 + f[v[k]];
  }
}
/** Squared distances (m^2) to the nearest dry point over a W x H grid of dry marks, cells cx by cy. */
export function distanceTransform(dry, W, H, cx, cy) {
  const job = distanceTransformGen(dry, W, H, cx, cy);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** distanceTransform as a job handing the frame back every TRANSFORM_STEP columns, then rows (the region's transform was 60 to 90 ms in one frame on a slow machine); the same numbers. */
export const TRANSFORM_STEP = 16;
export function* distanceTransformGen(dry, W, H, cx, cy) {
  const g = new Float64Array(W * H), n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = dry[y * W + x] ? 0 : Infinity;
    dt1(f, H, cy, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
    if (x % TRANSFORM_STEP === TRANSFORM_STEP - 1) yield;
  }
  const out = new Float64Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    dt1(f, W, cx, d, v, z);
    for (let x = 0; x < W; x++) out[y * W + x] = d[x];
    if (y % TRANSFORM_STEP === TRANSFORM_STEP - 1) yield;
  }
  return out;
}
/**
 * The square of the lattice round a direction, its distances to the shore (the same as distPoint's, by a transform): a job (a generator: a row of the lattice at a time), returning
 * { F, i0, j0, n, N, dist (Float32, n x n, m; SHORE.reach where no dry point is that near) }.
 */
export function* shoreRegionGen(body, nB) {
  const L = latticeOf(body, nB), n = REGION.n, W = caches(body);
  const ic = Math.round(L.x), jc = Math.round(L.y), [cx, cy] = cellSize(body, L.F, ic, jc);
  const pad = Math.ceil(SHORE.reach / Math.min(cx, cy)) + 2, M = n + 2 * pad, i0 = ic - n / 2, j0 = jc - n / 2;
  const dry = new Uint8Array(M * M);
  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) dry[y * M + x] = wetPoint(body, L.F, i0 - pad + x, j0 - pad + y, W) ? 0 : 1;
    yield;
  }
  const d2 = yield* distanceTransformGen(dry, M, M, cx, cy), dist = new Float32Array(n * n), half = 0.5 * Math.min(cx, cy);
  yield;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = d2[(y + pad) * M + x + pad], d = Math.sqrt(v);
      dist[y * n + x] = v === 0 ? 0 : d > SHORE.reach ? SHORE.reach : Math.max(0, d - half);
    }
    if (y % 64 === 63) yield;
  }
  return { F: L.F, i0, j0, n, N: L.N, dist };
}
/** shoreRegionGen run whole (the tests, and a first frame that wants it now). */
export function shoreRegion(body, nB) {
  const job = shoreRegionGen(body, nB);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
