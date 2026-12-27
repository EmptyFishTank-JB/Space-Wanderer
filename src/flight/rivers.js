// Terrain version 3's rivers and canyons (docs/terrain/landforms-plan.md stage 5, docs/terrain/stage5): river networks that run down the stage 1 to 4 ground to the sea, a lake's basin or a dry
// world's closed basins, carving valleys whose width and depth grow with the flow they carry (V-valleys in the mountains, flat floodplains with meanders on low ground, canyons with stepped walls where
// the ground is dry and stands high over the river's graded bed), deltas where a big river meets the sea and alluvial fans where a steep stream leaves its mountains; and a world's own canyons
// (river-sites.js: Valles Marineris at its true place, rifts by a generated world's geology).
//
// CELLS, NOT A WORLD-WIDE LOOP PER SAMPLE. The network is a hierarchy of the cube-face lattice (cubesphere.js), each level four times finer than the one before (`levels`): a cell holds one node, jittered
// in it (integers choose, floats place). Level 0 (cells of about 150 km) is routed once a world (a priority flood from the sea, or from a dry world's basins, its flow summed and its bed graded: the only
// world-wide pass, done once, as stage 4's maria levels are). A node of a finer level runs to the nearest coarser river within reach, or to its lowest neighbor of its own level, or nowhere (a pit);
// its bed lies a stream's depth under its ground, never under the bed it runs into and never steeper than its flow allows (Flint's law), so a bed always runs downhill and a river deep under high
// country cuts a gorge. At the sample the bed is held within the piece's wall height under the ground there and at least half a meter under it (a valley never deeper than its walls, a channel cut
// even where the bed runs over a hollow). A sample visits the cells round it in each level its grid carries (a cell's list of what reaches it is made once and kept), so its cost does not grow with the world.
//
// A RECORD is what both twins read: a straight piece of a river (kind 1) from a to b (m, body-fixed, on the sea-level sphere) with its bed z0 .. z1 (m), its channel's half width and depth, its
// floor's half width, its walls' slope, the strata steps in them, how high they reach, its meanders, how wet it is; or a fan (kind 2: an alluvial fan or a delta). applyRivers() caps the ground
// with each piece's valley (min of the ground and the bed plus its profile, softly), fans first: ONE function, used by heightSmooth3 (terrain3.js) and the card's JS twin; the GLSL twin is
// gpu-terrain-river-glsl.js (same numbers, same order). The processor makes each patch's list (riverList, packRivers); the card reads it from a table, one row a patch, as stage 4's impacts.
// Pure: no DOM.
import { lhash } from './landforms.js';
import { faceDir, dirToFace, cellCenter, cellAreaM2, cellsNear, latticeLevel, cellSizeM, projectToFace, NARROWEST } from './cubesphere.js';

export const RIVK = { seg: 1, fan: 2 };
/** Records a patch's list holds at most, texels a record, rows of the card's table (one a patch of a pass). */
export const MAX_RIV = 128, RIV_TEXELS = 6, RIV_ROWS = 64;
/** A grid of spacing s carries a record of size over BAND_LO s (faded in up to twice that). */
export const BAND_LO = 8;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const fr = Math.fround;
/** A number 0..1 of a cell (impacts.js rnd; the card's dRnd). */
export const rnd = (seed, i, j, k) => (lhash(i, j, k, seed) >>> 8) / 16777216;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ───────── a stream's numbers from its flow ─────────
/** A channel's half width and depth (m) from the area it drains (km²): about 1.2 sqrt(A) m wide (the Mississippi 2 km, a 100 km² creek 12 m) and 0.27 A^0.3 m deep. */
export const channelOf = (A) => [0.6 * Math.sqrt(A), 0.27 * A ** 0.3];
/** The steepest a graded bed runs (m/m) for the area it drains (km²): Flint's law, 0.25 A^-0.5, held to 0.004 .. 0.25. */
export const gradeOf = (A) => Math.max(0.0004, Math.min(0.25, 0.25 / Math.sqrt(Math.max(A, 1))));

/**
 * A river piece's record (kind 1). a, b: its ends (m, body-fixed, on the sea-level sphere); z0, z1: the bed there (m); o: { cw, cd (the channel's half width and depth), fw (the floor's half width
 * past it), ws (the walls' slope, m/m), ter (their strata steps' height, m; 0: none), hmax (how high the walls are cut, m), ma, mk (the meanders' amplitude, m, and half waves), sk (the shoulder's
 * softness, m), wet (water's share; under 0, a dry bed's), wob, wl (its course's wander either way, m, and its wavelength), seed, size (the band's: the stream's cell, m) }. id: its place in the order.
 */
export function makeSeg(a, b, z0, z1, o, id) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), Rm = Math.hypot(a[0], a[1], a[2]);
  const R = { kind: RIVK.seg, id, a, b, z0: fr(z0), z1: fr(z1), cw: fr(o.cw), cd: fr(o.cd), fw: fr(o.fw), ws: fr(o.ws), ter: fr(o.ter || 0), hmax: fr(o.hmax), ma: fr(o.ma || 0), mk: Math.max(1, Math.round(o.mk || 1)), sk: fr(o.sk || 0), wet: fr(o.wet || 0), wob: fr(o.wob || 0), wl: fr(o.wl || 1000), seed: (o.seed >>> 0) % 4194304, size: fr(o.size), v: o.v === 2 && !(o.ter > 0) ? 2 : 1 };
  // (the walls' own wander besides; shape 2's foot (sk, its radius) and spurs (spurOf) push them out too)
  R.reach = fr(R.cw + R.fw + (R.v === 2 ? (1.06 + spurOf(R.ws)) * R.hmax / R.ws + R.sk : (1 + (R.ter > 0 ? 0.28 : 0.06)) * R.hmax / R.ws) + R.ma + Math.abs(R.wob) + 1);
  R.mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  R.sag = R.reach + (L * L) / (4 * Rm) + 2; // (its every effect lies within this of its straight line: the chord's sag under the sphere besides)
  R.bound = L / 2 + R.sag; // (and within this of its middle)
  return R;
}
/**
 * A fan's record (kind 2): apex a (m), axis (a unit tangent there, the way it spreads), R (its radius, m), za, zt (its surface's height at the apex and at its toe, m), half (its half angle, rad), build
 * (1: an alluvial fan, built over the ground; 0: a delta, the ground laid flat to it), nd (distributaries), cw, cd (theirs), wet, seed, id.
 */
export function makeFan(a, axis, R, za, zt, half, build, nd, cw, cd, wet, seed, id) {
  const F = { kind: RIVK.fan, id, a, b: axis, R: fr(R), za: fr(za), zt: fr(zt), ch: fr(Math.cos(half)), half: fr(half), build: build ? 1 : 0, nd: Math.max(0, nd | 0), cw: fr(cw), cd: fr(cd), wet: fr(wet), seed: (seed >>> 0) % 4194304, size: fr(R) };
  F.reach = fr(F.R * 1.05); F.mid = a; F.bound = F.reach + 2; F.sag = F.bound;
  return F;
}
/** Shape 2's spurs: how far (a share of the walls' span) they push the upper walls in and out, more in a steep young valley (its interlocking spurs) than a broad old one. */
const spurOf = (ws) => 0.1 + 0.1 * clamp01((ws - 0.06) / 0.34);
const byOrder = (p, q) => q.kind - p.kind || q.size - p.size || p.id - q.id;

// ───────── the network ─────────
const RIVER_MIN_CELL = 450;
/**
 * A world's river network (made once; the cells' nodes made on first ask and kept). o: { Rm, seed, kind ('wet' | 'dry'), dens (0..1: how many of the levels), sea (a world with seas), ground(n, sM) =>
 * { h (m), wet (bool), arid (0..1), rain (opt: the share of the flow the place's climate gives, terrain version 4's planet generator) } the ground with no rivers at spacing sM, canyons (river-sites.js records), fanK, canyonK (the generated canyons' depth), deltaK,
 * prune (false: cellRecs makes every node of its square, for the tests that check mayReach changes nothing), shape (2: terrain version 4's valley walls, see capOf; else version 3's) }.
 */
export function makeRivers(o) {
  const Rm = o.Rm, L0 = latticeLevel(Rm, 150000), levels = [];
  for (let L = L0; levels.length < 5; L += 2) { const K = 32 * 2 ** L, cell = cellSizeM(Rm, K); if (cell < RIVER_MIN_CELL && levels.length) break; levels.push({ L, K, cell, half: cell * 0.75 }); }
  const NL = Math.max(1, Math.min(levels.length, Math.round(levels.length * Math.min(1, o.dens)) || 1));
  levels.length = o.kind === 'dry' ? Math.min(NL, 3) : NL;
  const rv = { ...o, levels, memo: new Map(), gmemo: new Map(), pmemo: new Map(), cells: levels.map(() => new Map()), merged: new Map(), net0: null, canyons: (o.canyons || []).slice(), stats: { nodes: 0, g: 0 } };
  rv.canyons.forEach((C, i) => { C.id = 1e15 + i; });
  return rv;
}
const MEMO_MAX = 160000;
function trim(rv) { if (rv.memo.size + rv.gmemo.size + rv.merged.size + (rv.pmemo.size >> 2) > MEMO_MAX) { rv.memo.clear(); rv.gmemo.clear(); rv.merged.clear(); rv.pmemo.clear(); rv.cells.forEach((m) => m.clear()); } }

const nodeKey = (k, f, ix, iy, K) => k + 8 * (f + 6 * (ix + K * iy));
/** A node's unit direction: its cell's middle jittered within half the cell. */
function nodeDir(rv, k, f, ix, iy) {
  const K = rv.levels[k].K, s = (rv.seed + 7919 * f + 104729 * (k + 1)) | 0;
  return faceDir(f, cellCenter(K, ix) + ((rnd(s, ix, iy, 1) - 0.5) * 1.0) / K, cellCenter(K, iy) + ((rnd(s, ix, iy, 2) - 0.5) * 1.0) / K, [0, 0, 0]);
}
/** The ground at a node (no rivers), kept. */
function groundOf(rv, k, f, ix, iy) {
  const K = rv.levels[k].K, key = nodeKey(k, f, ix, iy, K);
  let g = rv.gmemo.get(key);
  if (!g) {
    const n = nodeDir(rv, k, f, ix, iy), G = rv.ground(n, rv.levels[k].cell / 4);
    g = { n, h: G.h, wet: G.wet, arid: G.arid, rain: G.rain };
    rv.gmemo.set(key, g); rv.stats.g++;
    if (g.rain !== undefined) rv.rainy = true; // (a climate's world: a stream's flow is not held to its cell's area, cellRecs asks the ground before it passes a node by)
  }
  return g;
}
/** The cell of a direction at level k: [f, ix, iy]. */
function cellOf(rv, k, n) {
  const K = rv.levels[k].K, { f, u, v } = dirToFace(n);
  return [f, Math.min(K - 1, Math.max(0, Math.floor(((u + 1) / 2) * K))), Math.min(K - 1, Math.max(0, Math.floor(((v + 1) / 2) * K)))];
}
/** The eight neighbors of a cell at level k, across the faces' edges (each once). */
function neighbors(rv, k, f, ix, iy) {
  const K = rv.levels[k].K, out = [], seen = new Set();
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    let x = ix + dx, y = iy + dy, g = f;
    if (x < 0 || y < 0 || x >= K || y >= K) {
      const d = faceDir(f, cellCenter(K, x), cellCenter(K, y), [0, 0, 0]), c = cellOf(rv, k, d);
      [g, x, y] = c;
      if (g === f && x === ix && y === iy) continue;
    }
    const key = nodeKey(k, g, x, y, K);
    if (seen.has(key)) continue;
    seen.add(key); out.push([g, x, y]);
  }
  return out;
}

// ───────── level 0: routed once a world ─────────
function net0Of(rv) {
  if (rv.net0) return rv.net0;
  const { K, cell } = rv.levels[0], N = 6 * K * K, Rm = rv.Rm;
  const h = new Float64Array(N), wet = new Uint8Array(N), arid = new Float32Array(N), area = new Float64Array(N), dirs = new Array(N), rain = new Float32Array(N).fill(-1);
  const idx = (f, x, y) => (f * K + y) * K + x;
  for (let f = 0; f < 6; f++) for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) {
    const i = idx(f, x, y), g = groundOf(rv, 0, f, x, y);
    h[i] = g.h; wet[i] = g.wet ? 1 : 0; arid[i] = g.arid; dirs[i] = g.n; area[i] = cellAreaM2(Rm, K, x, y) / 1e6; if (g.rain !== undefined) rain[i] = g.rain;
  }
  const nb = new Array(N);
  for (let f = 0; f < 6; f++) for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) nb[idx(f, x, y)] = neighbors(rv, 0, f, x, y).map(([g, a, b]) => idx(g, a, b));
  // (a priority flood from the sea, or from every closed basin of a world with none: each cell drains to the one it was reached from; a basin under its rim is filled to it)
  const lev = new Float64Array(N), down = new Int32Array(N).fill(-1), done = new Uint8Array(N), ord = new Int32Array(N);
  const heap = []; let no = 0;
  const less = (a, b) => lev[a] < lev[b] || (lev[a] === lev[b] && a < b);
  const push = (k) => { heap.push(k); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && less(heap[l], heap[m])) m = l; if (r < heap.length && less(heap[r], heap[m])) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  let seeds = 0;
  if (rv.sea) for (let i = 0; i < N; i++) if (wet[i]) { done[i] = 1; lev[i] = 0; ord[no++] = i; seeds++; }
  if (seeds) { for (let i = 0; i < N; i++) if (wet[i] && nb[i].some((q) => !wet[q])) push(i); }
  else for (let i = 0; i < N; i++) if (nb[i].every((q) => h[q] > h[i] || (h[q] === h[i] && q > i))) { done[i] = 1; lev[i] = h[i]; ord[no++] = i; push(i); } // (a dry world: every closed basin's floor drains nowhere)
  // (the seeds were counted in ord already; the flood adds the rest in the order it reaches them)
  while (heap.length) {
    const c = pop();
    for (const q of nb[c]) { if (done[q]) continue; done[q] = 1; lev[q] = Math.max(h[q], lev[c] + 0.01); down[q] = c; ord[no++] = q; push(q); }
  }
  // (the flow: each land cell's area, wetter where it rains (a climate's runoff where the world has one: terrain version 4); summed downstream)
  const A = new Float64Array(N);
  for (let i = 0; i < N; i++) A[i] = wet[i] ? 0 : area[i] * (rv.kind === 'dry' ? 1 : rain[i] >= 0 ? rain[i] : 1 - 0.6 * arid[i]);
  for (let t = no - 1; t >= 0; t--) { const i = ord[t], q = down[i]; if (q >= 0 && !wet[i]) A[q] += A[i]; }
  // (the bed, downstream first: a stream's depth under the ground, never under the bed it runs into, never steeper than its flow allows)
  const bed = new Float64Array(N), len = new Float64Array(N);
  for (let t = 0; t < no; t++) {
    const i = ord[t], q = down[i];
    if (q < 0) { bed[i] = wet[i] ? -2 : h[i] - channelOf(Math.max(A[i], 1))[1]; continue; }
    const L = Math.hypot(dirs[i][0] - dirs[q][0], dirs[i][1] - dirs[q][1], dirs[i][2] - dirs[q][2]) * Rm, cd = channelOf(Math.max(A[i], 1))[1];
    len[i] = L;
    let lo = h[i], hi = h[i]; for (const j of nb[i]) { lo = Math.min(lo, h[j]); hi = Math.max(hi, h[j]); }
    bed[i] = Math.min(Math.max(h[i] - cd - incisionOf(rv, 0, A[i]), bed[q] + 0.0002 * L), bed[q] + gradeOf(A[i]) * L * (rv.kind === 'dry' ? 5 : 1)); // (a dry world's beds were graded long ago, and less: they cut less deep)
    bed[i] = Math.max(bed[i], h[i] - cd - maxCutOf(rv, 0, hi - lo, arid[i])); // (but no deeper under its ground than the country's own relief lets a valley be: a plateau's rivers run on it)
  }
  return (rv.net0 = { K, N, h, wet, arid, A, down, bed, lev, dirs, idx });
}
/** How far a stream's bed lies under its node's ground past its channel's depth (m): bigger streams a little deeper. */
/** The deepest a stream's bed lies under its node's ground past its channel (m): a share of the relief round it (rel: the highest less the lowest of its neighbors), more on dry, high ground (canyons). */
const maxCutOf = (rv, k, rel, arid) => Math.min(2500, (0.3 * rel + 5 + 0.0003 * rv.levels[k].cell) * (1 + 1.5 * (rv.kind === 'dry' ? 1 : arid) * (rv.canyonK ?? 1)));
const incisionOf = (rv, k, A) => (rv.kind === 'dry' ? 0.5 : 1) * Math.min(40, 2 + 2.5 * Math.log1p(A / 50));

// ───────── a node ─────────
/** A node of level k (made once): { n, p, h, wet, bed, A, tgt, recs }. */
export function nodeOf(rv, k, f, ix, iy) {
  const K = rv.levels[k].K, key = nodeKey(k, f, ix, iy, K);
  let N = rv.memo.get(key);
  if (N) return N;
  N = k === 0 ? node0(rv, f, ix, iy) : nodeK(rv, k, f, ix, iy);
  N.key = key;
  rv.memo.set(key, N); rv.stats.nodes++;
  if (N.tgt) N.recs = recordsOf(rv, N); else N.recs = [];
  return N;
}
function node0(rv, f, ix, iy) {
  const T = net0Of(rv), i = T.idx(f, ix, iy), Rm = rv.Rm, n = T.dirs[i];
  const N = { k: 0, f, ix, iy, n, p: [n[0] * Rm, n[1] * Rm, n[2] * Rm], h: T.h[i], wet: !!T.wet[i], arid: T.arid[i], bed: T.bed[i], A: Math.max(T.A[i], 1), tgt: null };
  const q = T.down[i];
  if (!N.wet && q >= 0) {
    const K = T.K, qf = Math.floor(q / (K * K)), qy = Math.floor((q - qf * K * K) / K), qx = q - qf * K * K - qy * K;
    N.tgt = { k: 0, f: qf, ix: qx, iy: qy, wetEnd: !!T.wet[q], p: T.dirs[q].map((v) => v * Rm), z: T.bed[q] };
  }
  return N;
}
/** Every record of levels below k whose bound comes near n (the cells' lists at n). */
function coarserNear(rv, k, n, p, maxD) {
  const out = [];
  for (let j = 0; j < k; j++) {
    const [f, x, y] = cellOf(rv, j, n), lv = rv.levels[j], list = rv.cells[j].get(nodeKey(j, f, x, y, lv.K));
    if (list || j === 0 || rv.prune === false) { for (const R of list || cellRecs(rv, j, f, x, y)) if (R.kind === RIVK.seg) out.push(R); continue; }
    // (the cell's list not made yet: the same pieces in the same order, but a node not made yet is left out where none of its pieces can pass within maxD of p, so cannot be the junction)
    const c = faceDir(f, cellCenter(lv.K, x), cellCenter(lv.K, y), [0, 0, 0]), Rm = rv.Rm, cp = [c[0] * Rm, c[1] * Rm, c[2] * Rm], extra = lv.half + 0.6 * lv.cell;
    // (first by the cells between: a cell's every way across is at least NARROWEST of its size, and no node's pieces reach past its farthest target, 2.83 cells, from it)
    const F = dirToFace(n), pu = ((F.u + 1) / 2) * lv.K, pv = ((F.v + 1) / 2) * lv.K, far = (3 * lv.cell + maxD + 5 + (11 * lv.cell * lv.cell) / Rm) / (NARROWEST * lv.cell);
    cellsNear(c, Rm, lv.K, lv.half + 4.2 * lv.cell, (nf, a, b) => {
      if (nf === F.f && Math.max(a - pu, pu - a - 1, b - pv, pv - b - 1) > far) return;
      const N = rv.memo.get(nodeKey(j, nf, a, b, lv.K)) || (mayReach(rv, j, nf, a, b, cp, extra) && mayPass(rv, j, nf, a, b, p, maxD) ? nodeOf(rv, j, nf, a, b) : null);
      if (N) for (const R of N.recs) { if (R.kind !== RIVK.seg) continue; const r = R.bound + extra, dx = cp[0] - R.mid[0], dy = cp[1] - R.mid[1], dz = cp[2] - R.mid[2]; if (dx * dx + dy * dy + dz * dz < r * r) out.push(R); }
    });
  }
  return out;
}
/** The nearest point (and its bed) on a river record to the point p (m) along the ground (the tangent plane at p): { d, t, pt, z } or null past maxD. */
function nearestOn(R, p, up, maxD) {
  // (first by its middle: the piece's shadow on the ground's plane lies within half its length of its middle's, so one farther than that past maxD is out; most of a cell's list is)
  const wx = p[0] - R.mid[0], wy = p[1] - R.mid[1], wz = p[2] - R.mid[2], wu = wx * up[0] + wy * up[1] + wz * up[2], far = Math.sqrt(Math.max(0, wx * wx + wy * wy + wz * wz - wu * wu)) - (R.bound - R.sag) - 1;
  if (far > maxD) return null;
  const v = sub(p, R.a), e = sub(R.b, R.a), vu = dot(v, up), eu = dot(e, up);
  const vx = v[0] - up[0] * vu, vy = v[1] - up[1] * vu, vz = v[2] - up[2] * vu, ex = e[0] - up[0] * eu, ey = e[1] - up[1] * eu, ez = e[2] - up[2] * eu;
  const L2 = ex * ex + ey * ey + ez * ez || 1, t = clamp01((vx * ex + vy * ey + vz * ez) / L2), d = Math.hypot(vx - ex * t, vy - ey * t, vz - ez * t);
  if (d > maxD) return null;
  const q = [R.a[0] + e[0] * t, R.a[1] + e[1] * t, R.a[2] + e[2] * t], l = Math.hypot(q[0], q[1], q[2]), Rm = Math.hypot(p[0], p[1], p[2]);
  return { d, t, pt: [(q[0] / l) * Rm, (q[1] / l) * Rm, (q[2] / l) * Rm], z: R.z0 + (R.z1 - R.z0) * t, R };
}
function nodeK(rv, k, f, ix, iy) {
  const lv = rv.levels[k], g = groundOf(rv, k, f, ix, iy), Rm = rv.Rm, n = g.n, p = [n[0] * Rm, n[1] * Rm, n[2] * Rm];
  const A = (lv.cell * lv.cell) / 1e6 * (rv.kind === 'dry' ? 1 : g.rain !== undefined ? g.rain : 1 - 0.6 * g.arid), [, cd] = channelOf(A);
  const N = { k, f, ix, iy, n, p, h: g.h, wet: g.wet, arid: g.arid, bed: g.h - cd, A, tgt: null };
  if (g.wet) return N;
  // (the nearest coarser river within reach that lies below this node; the lowest neighbor of this level)
  let J = null;
  for (const R of coarserNear(rv, k, n, p, 2.2 * lv.cell)) {
    const c = nearestOn(R, p, n, 2.2 * lv.cell);
    if (c && c.z < g.h - 0.5 * cd && (!J || c.d < J.d)) J = c;
  }
  let low = null, lo = g.h, hi = g.h;
  for (const [nf, nx, ny] of neighbors(rv, k, f, ix, iy)) { const q = groundOf(rv, k, nf, nx, ny); lo = Math.min(lo, q.h); hi = Math.max(hi, q.h); if (q.h < g.h - 0.05 && (!low || q.h < low.g.h)) low = { f: nf, ix: nx, iy: ny, g: q }; }
  let bt;
  if (J && (J.d <= 1.1 * lv.cell || !low)) { N.tgt = { junction: true, p: J.pt, z: J.z, R: J.R }; bt = J.z; }
  else if (low) {
    if (low.g.wet) { N.tgt = { k, f: low.f, ix: low.ix, iy: low.iy, wetEnd: true, p: low.g.n.map((v) => v * Rm), z: -cd }; bt = -cd; }
    else { const M = nodeOf(rv, k, low.f, low.ix, low.iy); N.tgt = { k, f: low.f, ix: low.ix, iy: low.iy, p: M.p, z: M.bed, M }; bt = M.bed; }
  } else return N; // (a pit: the stream ends here)
  const L = Math.hypot(p[0] - N.tgt.p[0], p[1] - N.tgt.p[1], p[2] - N.tgt.p[2]);
  N.bed = Math.min(Math.max(g.h - cd - incisionOf(rv, k, A), bt + 0.0005 * L), bt + gradeOf(A) * L * (rv.kind === 'dry' ? 5 : 1));
  N.bed = Math.max(N.bed, g.h - cd - maxCutOf(rv, k, hi - lo, g.arid));
  N.tgt.z = bt;
  return N;
}

// ───────── a node's records ─────────
/** The polyline from a node to its target: its middle points pushed aside (once, or twice for level 0's long reaches), on the sphere. */
function pathOf(rv, N) {
  const Rm = rv.Rm, s = (rv.seed ^ (N.key % 2147483647)) | 0;
  let pts = [N.p, N.tgt.p];
  const steps = N.k === 0 ? 3 : 1;
  for (let st = 0; st < steps; st++) {
    const out = [pts[0]];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], up = unit(m), e = sub(b, a), side = unit(cross(up, e)), L = Math.hypot(e[0], e[1], e[2]);
      const off = (rnd(s, st, i, 7) - 0.5) * 0.36 * L, q = [m[0] + side[0] * off, m[1] + side[1] * off, m[2] + side[2] * off], ql = Math.hypot(q[0], q[1], q[2]);
      out.push([(q[0] / ql) * Rm, (q[1] / ql) * Rm, (q[2] / ql) * Rm], b);
    }
    pts = out;
  }
  return pts;
}
/** A river's shape from its flow, the incision under its ground and the dryness round it. */
function shapeOf(rv, k, A, I, arid, Ls) {
  const [cw, cd] = channelOf(A), cell = rv.levels[k].cell;
  const mtn = smooth(25, 350, I), dry = rv.kind === 'dry' ? 1 : arid;
  const canyon = clamp01(dry * smooth(150, 700, I) * (rv.canyonK ?? 1));
  let ws = mix(0.06, 0.4, mtn), fw = cw * mix(12, 1.2, mtn) + 0.04 * I * (1 - mtn);
  ws = mix(ws, 1.6, canyon); fw = mix(fw, cw * 1.5 + 0.06 * I, canyon);
  const lam = 24 * cw, flat = 1 - smooth(15, 120, I);
  const ma = Math.min(0.1 * lam, 0.4 * fw) * flat * (rv.kind === 'dry' ? 0.5 : 1), mk = Math.max(1, Math.round((2 * Ls) / lam));
  const ter = canyon > 0.05 ? mix(40, 160, rnd(rv.seed, k, Math.floor(A), 3)) : 0;
  const v2 = rv.shape === 2 && !(ter > 0); // (shape 2: a valley's own walls, not a canyon's strata)
  if (v2) ws *= 0.65; // (its eased cut steepens the walls' lower half to about 1.7 times ws and rounds their upper: the same steepest slope as version 3's straight walls, a little under)
  const wob = 0.1 * Ls, budget = Math.max(5, ((0.9 * cell - cw - fw - ma - wob) * ws) / (v2 ? 1.5 : 1.28)), hmax = Math.min(1.3 * I + 40, 2500, budget);
  // (shape 2: sk is the radius of the walls' foot, a share of their span: a young V's narrow, an old valley's broad)
  const sk = v2 ? mix(0.2, 0.06, mtn) * (hmax / ws) : Math.min(30, 4 + 0.05 * hmax) * (1 - 0.7 * canyon);
  return { cw, cd: cd * (rv.kind === 'dry' ? 0.6 : 1), fw, ws, ter, hmax, ma, mk, sk, wob, wl: Math.max(200, Ls / 3), size: cell, v: v2 ? 2 : 1 };
}
function recordsOf(rv, N) {
  const pts = pathOf(rv, N), T = N.tgt, out = [];
  let tot = 0; const seg = [];
  for (let i = 0; i + 1 < pts.length; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]); seg.push(l); tot += l; }
  const I = Math.max(0, N.h - N.bed), sh = shapeOf(rv, N.k, N.A, I, N.arid, tot / seg.length);
  const wet = rv.kind === 'dry' ? -1 : N.arid > 0.6 && N.k >= 2 ? -0.8 : N.arid > 0.4 && N.k >= 3 ? -0.6 : 1;
  let acc = 0;
  for (let i = 0; i < seg.length; i++) {
    const z0 = mix(N.bed, T.z, acc / tot), z1 = mix(N.bed, T.z, (acc + seg[i]) / tot);
    out.push(makeSeg(pts[i], pts[i + 1], z0, z1, { ...sh, wet, seed: (N.key * 8 + i) % 4194301 }, N.key * 16 + i));
    acc += seg[i];
  }
  // (a delta where a big river meets the sea; an alluvial fan where a steep stream leaves its mountains for gentle ground)
  if (T.wetEnd && N.A > 20000 && (rv.deltaK ?? 1) > 0 && rv.kind !== 'dry') {
    const axis = unit(sub(T.p, N.p)), up = N.n, ax = unit(sub(axis, up.map((v) => v * dot(axis, up)))), R = Math.min(0.8 * tot, 9000 * Math.sqrt(N.A / 1e4) * (rv.deltaK ?? 1));
    out.push(makeFan(N.p, ax, R, Math.max(N.bed, 0) + sh.cd + 3, -4, 0.75, 0, 3 + Math.floor(3 * rnd(rv.seed, N.ix, N.iy, 11)), sh.cw * 0.45, sh.cd * 0.8, 1, (N.key * 3) % 4194301, N.key * 16 + 15));
  } else if (T.M && (N.h - T.M.h) / Math.max(1, tot) > 0.06 && N.k >= 1 && (rv.fanK ?? 1) > 0) { // (by the ground's own steepness: the beds are graded)
    const M = T.M, MT = M.tgt, Sg = (N.h - M.h) / Math.max(1, tot);
    if (MT) {
      const ml = Math.hypot(MT.p[0] - M.p[0], MT.p[1] - M.p[1], MT.p[2] - M.p[2]), so = (M.h - (MT.M ? MT.M.h : MT.z)) / Math.max(1, ml);
      if (so < 0.3 * Sg && so < 0.02) {
        const dry = rv.kind === 'dry' ? 1 : N.arid, R = rv.levels[N.k].cell * (0.25 + 0.25 * dry) * (rv.fanK ?? 1), axis = unit(sub(MT.p, M.p)), up = M.n, ax = unit(sub(axis, up.map((v) => v * dot(axis, up))));
        out.push(makeFan(M.p, ax, R, M.h + 0.01 * R + 1, M.h - 0.035 * R, 0.6 + 0.3 * rnd(rv.seed, N.ix, N.iy, 12), 1, 0, 0, 0, 0, (N.key * 5) % 4194301, N.key * 16 + 14));
      }
    }
  }
  return out;
}

// ───────── the cells' lists ─────────
/** The records of level k's nodes whose bound reaches the cell (f, ix, iy), or within 0.6 of a cell of it (what a finer node's search for a junction needs); kept. */
export function cellRecs(rv, k, f, ix, iy) {
  const lv = rv.levels[k], key = nodeKey(k, f, ix, iy, lv.K), M = rv.cells[k];
  let list = M.get(key);
  if (list) return list;
  const c = faceDir(f, cellCenter(lv.K, ix), cellCenter(lv.K, iy), [0, 0, 0]), Rm = rv.Rm, cp = [c[0] * Rm, c[1] * Rm, c[2] * Rm];
  list = [];
  const extra = lv.half + 0.6 * lv.cell;
  if (k > 0) net0Of(rv); // (the world's ground is known first: whether it has a climate)
  cellsNear(c, Rm, lv.K, lv.half + 4.2 * lv.cell, (nf, x, y) => { // (a node's pieces reach at most 2.2 cells to their target and 1 cell either side)
    const N = rv.memo.get(nodeKey(k, nf, x, y, lv.K)) || (k > 0 && rv.prune !== false && !mayReach(rv, k, nf, x, y, cp, extra) ? null : nodeOf(rv, k, nf, x, y));
    if (N) for (const R of N.recs) { const r = R.bound + extra; const dx = cp[0] - R.mid[0], dy = cp[1] - R.mid[1], dz = cp[2] - R.mid[2]; if (dx * dx + dy * dy + dz * dz < r * r) list.push(R); }
  });
  M.set(key, list);
  return list;
}
/**
 * Whether a node of level k (not made yet) could have a record that cellRecs takes for the cell whose middle is cp (m), with its margin extra (m): false only where none can, from where the node lies
 * and how far its target can be (a junction within 2.2 cells, or its farthest neighbor), without making it. The square cellsNear visits is most of it nodes that reach nowhere near the cell, and
 * making each would ask the ground round it and the coarser levels round that (a few thousand nodes for one point of fresh ground). The bounds follow recordsOf, pathOf and shapeOf:
 *  - a piece lies on the path from the node to its target T (Dt away), its middle point at most 0.531 Dt out (pushed aside by up to 0.18 of the way): a piece's middle and half length together
 *    reach at most 1.032 Dt from the node, past which its bound adds its reach and the chord's sag;
 *  - its reach is at most 0.9 cells and a meter where the walls' height is held by the cell's budget, else (held to 5 m) the channel, floor, meanders and wander besides 6.4 / 0.06 m of wall
 *    (shape 2's: 7.5 / 0.039, its foot and spurs besides and its gentlest walls 0.65 of version 3's);
 *  - a delta's apex is the node (radius at most 0.8 of the path), an alluvial fan's the target (radius at most half a cell, by fanK).
 * Exact: a node passed by has no record the list would take, so the list is the same, in the same order.
 */
const Q = [0, 0, 0];
function mayReach(rv, k, f, x, y, cp, extra) {
  const lv = rv.levels[k], key = nodeKey(k, f, x, y, lv.K);
  let S = rv.pmemo.get(key);
  if (!S) { S = reachOf(rv, k, f, x, y); rv.pmemo.set(key, S); }
  if (S.lim < 0) return false;
  const dx = cp[0] - S.x, dy = cp[1] - S.y, dz = cp[2] - S.z, r = S.lim + extra;
  return dx * dx + dy * dy + dz * dz < r * r;
}
/**
 * Whether a node of level k (not made yet) could have a piece passing within maxD of p (m) along the ground there (nodeK's search for a junction, nearestOn): every point of its pieces lies within
 * Dt (and the path's bulge) of the node, the chord under the sphere and the tilt of the ground's plane taken off. False only where none can.
 */
function mayPass(rv, k, f, x, y, p, maxD) {
  const key = nodeKey(k, f, x, y, rv.levels[k].K), S = rv.pmemo.get(key) || reachOf(rv, k, f, x, y), Rm = rv.Rm;
  if (!rv.pmemo.has(key)) rv.pmemo.set(key, S);
  if (S.lim < 0) return false;
  const Dp = S.Dt + (0.2 * S.Dt * S.Dt) / Rm + 1, s = Math.hypot(p[0] - S.x, p[1] - S.y, p[2] - S.z) - Dp;
  return !(s - ((S.Dt * S.Dt) / Rm + 1 + (s * s) / (2 * Rm)) > maxD + 1);
}
/** A node's place (m) and how far from it a record of its can reach, without making it (mayReach): { x, y, z, lim, Dt (how far its target can be) } (lim under 0: none, a wet node). */
function reachOf(rv, k, f, x, y) {
  const lv = rv.levels[k], cell = lv.cell, Rm = rv.Rm, K = lv.K, n = nodeDir(rv, k, f, x, y);
  let Af = 1.6; // (the share of the cell's area a stream's flow is, at most: 1 less 0.6 of the aridity, or 1 on a dry world)
  if (rv.rainy) { const g = groundOf(rv, k, f, x, y); if (g.wet) return { x: 0, y: 0, z: 0, lim: -1 }; Af = rv.kind === 'dry' ? 1 : g.rain !== undefined ? Math.max(0, g.rain) : 1.6; }
  // (its target: a junction within 2.2 cells, or a neighbor's node, which lies in the block of nine cells round it: on its face none farther than the block's farthest corner, its edges great circles)
  let Dt = 2.2 * cell * 1.01 + 1;
  if (x > 0 && y > 0 && x < K - 1 && y < K - 1) {
    for (let c = 0; c < 4; c++) { const q = faceDir(f, -1 + (2 * (c & 1 ? x + 2 : x - 1)) / K, -1 + (2 * (c & 2 ? y + 2 : y - 1)) / K, Q); Dt = Math.max(Dt, Math.hypot(q[0] - n[0], q[1] - n[1], q[2] - n[2]) * Rm + 1); }
  } else for (const [g, a, b] of neighbors(rv, k, f, x, y)) { const q = nodeDir(rv, k, g, a, b); Dt = Math.max(Dt, Math.hypot(q[0] - n[0], q[1] - n[1], q[2] - n[2]) * Rm + 1); }
  const fanK = Math.max(0, rv.fanK ?? 1), A = (cell * cell) / 1e6 * Af, cw = 0.6 * Math.sqrt(A), cd = 0.27 * A ** 0.3;
  const lim = Math.max(1.04 * Dt + (0.25 * Dt * Dt) / Rm + Math.max(0.9 * cell, cw + 1.4 * (12 * cw + 0.06 * (cd + 2500)) + 0.06 * Dt + (rv.shape === 2 ? 7.5 / 0.039 : 6.4 / 0.06)) + 5, 0.9 * Dt + 3, Dt + 0.53 * cell * fanK + 3) + 1;
  return { x: n[0] * Rm, y: n[1] * Rm, z: n[2] * Rm, lim, Dt };
}
/** Whether a record's effect may reach within r of the point p (m): by its straight line (a fan by its apex). */
function reaches(R, px, py, pz, r) {
  const ax = px - R.a[0], ay = py - R.a[1], az = pz - R.a[2], lim = R.sag + r;
  if (R.kind !== RIVK.seg) return ax * ax + ay * ay + az * az < lim * lim;
  const ex = R.b[0] - R.a[0], ey = R.b[1] - R.a[1], ez = R.b[2] - R.a[2], t = clamp01((ax * ex + ay * ey + az * ez) / (ex * ex + ey * ey + ez * ez || 1));
  const dx = ax - ex * t, dy = ay - ey * t, dz = az - ez * t;
  return dx * dx + dy * dy + dz * dz < lim * lim;
}
let STAMP = 1;
/** Visit the cells of level k a disk of radius rho (m) round n can touch (on every face it reaches; fewer than cubesphere.js cellsNear's square, which keeps a cell's margin). */
function cellsCover(rv, k, n, rho, visit) {
  const lv = rv.levels[k], K = lv.K, r = rho / (NARROWEST * lv.cell);
  for (let f = 0; f < 6; f++) {
    const p = projectToFace(n, f);
    if (!p) continue;
    const cu = ((p.u + 1) / 2) * K, cv = ((p.v + 1) / 2) * K, i0 = Math.max(0, Math.floor(cu - r)), i1 = Math.min(K - 1, Math.floor(cu + r)), j0 = Math.max(0, Math.floor(cv - r)), j1 = Math.min(K - 1, Math.floor(cv + r));
    for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) visit(f, x, y);
  }
}
/** Everything that can reach a cell of level k, the coarser levels' and the world's canyons with it, in order; kept. */
function mergedOf(rv, k, n) {
  const [f, x, y] = cellOf(rv, k, n), key = nodeKey(k, f, x, y, rv.levels[k].K);
  let list = rv.merged.get(key);
  if (list) return list;
  const stamp = ++STAMP, lv = rv.levels[k], c = faceDir(f, cellCenter(lv.K, x), cellCenter(lv.K, y), [0, 0, 0]), Rm = rv.Rm;
  list = [];
  for (let j = 0; j <= k; j++) { const [g, a, b] = j === k ? [f, x, y] : cellOf(rv, j, c); for (const R of cellRecs(rv, j, g, a, b)) if (R._s !== stamp) { R._s = stamp; list.push(R); } }
  for (const R of rv.canyons) if (reaches(R, c[0] * Rm, c[1] * Rm, c[2] * Rm, lv.half)) list.push(R);
  list.sort(byOrder);
  rv.merged.set(key, list);
  return list;
}
/**
 * The records whose effect reaches the direction n on a grid of spacing sM (m), in the order they are applied, into out. rv: the world's (terrain3.js riversOf).
 */
export function riversAt(rv, n, sM, out = []) {
  out.length = 0;
  if (!rv) return out;
  trim(rv); // (only here and in riverList: a list made while the kept nodes were cleared would hold one river twice)
  const Rm = rv.Rm, px = n[0] * Rm, py = n[1] * Rm, pz = n[2] * Rm, cut = BAND_LO * sM;
  let k = -1;
  while (k + 1 < rv.levels.length && rv.levels[k + 1].cell > cut) k++;
  if (k < 0) { for (const R of rv.canyons) if (R.size > cut && reaches(R, px, py, pz, 0)) out.push(R); return out.length > 1 ? out.sort(byOrder) : out; }
  for (const R of mergedOf(rv, k, n)) if (R.size > cut && reaches(R, px, py, pz, 0)) out.push(R);
  return out;
}
/**
 * A patch's list for the card: every record that reaches any of its samples (mid: its middle, m, body-fixed; rho: how far its farthest sample is, m) on its grid of spacing sM, in order. stats
 * (optional) counts what did not fit.
 */
export function riverList(rv, mid, rho, sM, out = [], stats = null) {
  out.length = 0;
  if (!rv) return out;
  trim(rv);
  const ml = Math.hypot(mid[0], mid[1], mid[2]), n = [mid[0] / ml, mid[1] / ml, mid[2] / ml], cut = BAND_LO * sM, stamp = ++STAMP;
  const take = (R) => { if (R._s !== stamp) { R._s = stamp; if (R.size > cut && reaches(R, mid[0], mid[1], mid[2], rho)) out.push(R); } };
  for (let k = 0; k < rv.levels.length; k++) {
    if (!(rv.levels[k].cell > cut)) break;
    cellsCover(rv, k, n, rho, (f, x, y) => { for (const R of cellRecs(rv, k, f, x, y)) take(R); });
  }
  for (const R of rv.canyons) take(R);
  out.sort(byOrder);
  if (out.length > MAX_RIV) { if (stats) stats.over = (stats.over || 0) + out.length - MAX_RIV; out.length = MAX_RIV; }
  if (stats) stats.max = Math.max(stats.max || 0, out.length);
  return out;
}
/** A list into the card's table, row `row` (RIV_TEXELS texels a record): its points as offsets (m) from mid (the patch's middle). */
export function packRivers(list, mid, data, row) {
  const o0 = row * MAX_RIV * RIV_TEXELS * 4;
  list.forEach((R, i) => {
    const o = o0 + i * RIV_TEXELS * 4;
    data[o] = R.a[0] - mid[0]; data[o + 1] = R.a[1] - mid[1]; data[o + 2] = R.a[2] - mid[2]; data[o + 3] = R.kind;
    if (R.kind === RIVK.seg) {
      data[o + 4] = R.b[0] - mid[0]; data[o + 5] = R.b[1] - mid[1]; data[o + 6] = R.b[2] - mid[2]; data[o + 7] = R.size;
      data[o + 8] = R.z0; data[o + 9] = R.z1; data[o + 10] = R.cw; data[o + 11] = R.cd;
      data[o + 12] = R.fw; data[o + 13] = R.ws; data[o + 14] = R.ter; data[o + 15] = R.hmax;
      data[o + 16] = R.ma; data[o + 17] = R.mk; data[o + 18] = R.sk; data[o + 19] = R.wet;
      data[o + 20] = R.wob; data[o + 21] = R.wl; data[o + 22] = R.seed + (R.v === 2 ? 4194304 : 0); data[o + 23] = R.reach; // (shape 2 in the seed's 23rd bit)
    } else {
      data[o + 4] = R.b[0]; data[o + 5] = R.b[1]; data[o + 6] = R.b[2]; data[o + 7] = R.size;
      data[o + 8] = R.za; data[o + 9] = R.zt; data[o + 10] = R.R; data[o + 11] = R.ch;
      data[o + 12] = R.build; data[o + 13] = R.nd; data[o + 14] = R.cw; data[o + 15] = R.cd;
      data[o + 16] = R.half; data[o + 17] = 0; data[o + 18] = 0; data[o + 19] = R.wet;
      data[o + 20] = 0; data[o + 21] = 0; data[o + 22] = R.seed; data[o + 23] = R.reach;
    }
  });
  return list.length;
}

// ───────── the profiles (both twins) ─────────
/** A smooth minimum of a and b over k (exactly a where b is k or more above it). */
const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = clamp01(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
/** The walls' wander along a river: a smooth value noise of its own, -1..1. */
function wander(seed, x) { const i = Math.floor(x), f = x - i, a = rnd(seed, i, 0, 9), b = rnd(seed, i + 1, 0, 9), s = f * f * (3 - 2 * f); return 2 * (a + (b - a) * s) - 1; }
const OUT = { h0: 0, h1: 0, wet: 0, dry: 0, wall: 0 };
const fract = (x) => x - Math.floor(x); // (a meander's phase reduced first: the card's sine of a big angle is not exact)
/** A river piece's cap (m) at lateral distance d (m) over its bed z on a grid of spacing sp (its channel, floor, walls and their strata), and the walls' raw height (into W); al: how far along it (m), tl: the same as a share of it (shape 2). */
let W = 0;
function capOf(R, d, z, sp, al, tl = 0.5) {
  const kc = smooth(0.5 * sp, 1.5 * sp, R.cw), ch = d < R.cw ? -R.cd * kc * (1 - (d / R.cw) * (d / R.cw)) : 0;
  if (R.v === 2) {
    // (shape 2: the walls start from the floor on a round foot (a hyperbola of radius sk, its slope ws far up), and their upper parts wander in and out along the river at two scales: spurs and
    // the hollows between them, so no two contours run parallel; the floor's edge stays near its line)
    // (the wander and spurs taper off at the piece's ends, where the next piece's, of another seed, take over: the walls meet there)
    const span = R.hmax / R.ws, scale = R.fw + span + 1, kw = smooth(2 * sp, 6 * sp, span) * smooth(0, 0.25, tl) * smooth(0, 0.25, 1 - tl), ww = 0.06 * span * kw, A = spurOf(R.ws) * span * kw;
    const xr = Math.max(0, d - ww * wander(R.seed + 1, al / (2.5 * scale)) - R.cw - R.fw), so = A * (0.75 * wander(R.seed + 3, al / (1.4 * scale)) + 0.25 * wander(R.seed + 4, al / (0.35 * scale)));
    const x = Math.max(0, xr - so * xr / Math.sqrt(xr * xr + 0.49 * span * span));
    W = R.ws * (Math.sqrt(x * x + R.sk * R.sk) - R.sk);
    return z + ch + W;
  }
  // (the walls wander in and out along the river, spurs and alcoves, more in a canyon; their strata steps wander in height)
  const span = R.hmax / R.ws, scale = R.fw + span + 1, ww = (R.ter > 0 ? 0.28 : 0.06) * span * smooth(2 * sp, 6 * sp, span);
  const x = Math.max(0, d - ww * wander(R.seed + 1, al / (2.5 * scale)) - R.cw - R.fw);
  let w = R.ws * x;
  W = w;
  if (R.ter > 0) { const kt = smooth(3 * sp, 6 * sp, R.ter), sh = 0.45 * wander(R.seed + 2, al / (4 * scale)), q = w / R.ter + sh, fl = Math.floor(q); w = mix(w, Math.max(0, R.ter * (fl + smooth(0.5, 1, q - fl) - sh)), kt); }
  return z + ch + w;
}
/**
 * The rivers of list (in order) at the sample p (m, on the sea-level sphere; up its unit direction), over the ground h0 (m: on the grid of spacing sp) and h1 (the parent's, 2 sp). Returns { h0, h1 (the
 * ground after, m), wet, dry, wall (the card's marks: water, a dry bed, a shape 2 valley's wall, 0..1) }. marks: work the marks out too.
 */
export function applyRivers(list, px, py, pz, ux, uy, uz, sp, h0, h1, marks = false, out = OUT, young = null) {
  // (a young crater keeps them off where they would cut less than about its own depth: impacts.js youngMask, { k, r, n }; a deep canyon still runs through a small one)
  const yn = young ? young.n : 0;
  const keepAt = (c) => { let m = 0; for (let i = 0; i < yn; i++) m = Math.max(m, young.k[i] * (1 - smooth(0.4 * young.r[i], 1.2 * young.r[i], c))); return 1 - m; };
  let wet = 0, dry = 0, wall = 0;
  const g0 = h0, g1 = h1; // (the ground before any river: how deep a valley may cut and how high a bed may stand are measured from it)
  let szR = -1, r0 = h0, r1 = h1; // (shape 2: the ground after the bigger streams' valleys only, so the pieces of one size do not cut under each other)
  for (const R of list) {
    const ax = px - R.a[0], ay = py - R.a[1], az = pz - R.a[2];
    if (R.kind === RIVK.fan) {
      const vu = ax * ux + ay * uy + az * uz, vx = ax - ux * vu, vy = ay - uy * vu, vz = az - uz * vu, r = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (r >= R.reach) continue;
      const b = R.b, c = r > 1e-3 ? (vx * b[0] + vy * b[1] + vz * b[2]) / r : 1, x = r / R.R;
      const sx = uy * b[2] - uz * b[1], sy = uz * b[0] - ux * b[2], sz = ux * b[1] - uy * b[0], sn = r > 1e-3 ? (vx * sx + vy * sy + vz * sz) / r : 0;
      const wgt = smooth(R.ch - 0.2, R.ch + 0.08, c) * (1 - smooth(0.75, 1, x));
      const cone = R.za + (R.zt - R.za) * Math.pow(Math.min(x, 1), 0.85);
      for (let k = 0; k < 2; k++) {
        const s = k ? 2 * sp : sp, kb = smooth(BAND_LO * s, 2 * BAND_LO * s, R.size) * (yn ? keepAt(Math.abs(cone - (k ? h1 : h0))) : 1), w = wgt * kb;
        let h = k ? h1 : h0;
        h = R.build > 0 ? h + Math.max(0, cone - h) * w : h + (cone - h) * w * 0.9;
        // (a delta's distributaries: channels out from the apex, spread over the fan)
        if (R.nd > 0 && w > 0) {
          const kc = smooth(0.5 * s, 1.5 * s, R.cw), th = Math.atan2(sn, c);
          for (let j = 0; j < R.nd; j++) {
            const tj = ((j + 0.5) / R.nd - 0.5) * 2 * R.half * 0.8 + 0.25 * R.half * (rnd(R.seed, j, 0, 1) - 0.5) * x, dth = th - tj;
            if (Math.cos(dth) <= 0) continue;
            const dd = r * Math.abs(Math.sin(dth)), cwj = R.cw * (0.5 + 0.5 * x);
            if (dd < cwj) { h -= R.cd * kc * (1 - (dd / cwj) * (dd / cwj)) * smooth(0.02, 0.15, x) * w; if (marks && !k) wet = Math.max(wet, R.wet * w * smooth(0.25 * s, 0.75 * s, cwj) * (1 - smooth(0.7, 1, dd / cwj))); }
          }
        }
        if (k) h1 = h; else h0 = h;
      }
      continue;
    }
    // (the piece's geometry in the ground's plane at the sample: the sag of the chord under the sphere drops out)
    let ex = R.b[0] - R.a[0], ey = R.b[1] - R.a[1], ez = R.b[2] - R.a[2];
    const vu = ax * ux + ay * uy + az * uz, eu = ex * ux + ey * uy + ez * uz;
    const vx = ax - ux * vu, vy = ay - uy * vu, vz = az - uz * vu;
    ex -= ux * eu; ey -= uy * eu; ez -= uz * eu;
    const L2 = ex * ex + ey * ey + ez * ez, L = Math.sqrt(L2), tt = (vx * ex + vy * ey + vz * ez) / L2, t = clamp01(tt);
    const sx = (uy * ez - uz * ey) / L, sy = (uz * ex - ux * ez) / L, sz = (ux * ey - uy * ex) / L, lat = vx * sx + vy * sy + vz * sz;
    let d;
    if (tt < 0) d = Math.sqrt(lat * lat + tt * tt * L2);
    else if (tt > 1) d = Math.sqrt(lat * lat + (tt - 1) * (tt - 1) * L2);
    else d = Math.abs(lat - R.ma * Math.sin(6.283185307179586 * fract(0.5 * R.mk * t)) - (R.wob !== 0 ? R.wob * wander(R.seed, (t * L) / R.wl) * 4 * t * (1 - t) : 0)); // (its meanders, and its course's own wander)
    if (d - R.ma - Math.abs(R.wob) >= R.reach) continue;
    const z = R.z0 + (R.z1 - R.z0) * t;
    if (R.size !== szR) { szR = R.size; r0 = h0; r1 = h1; }
    for (let k = 0; k < 2; k++) {
      const s = k ? 2 * sp : sp, kb = smooth(BAND_LO * s, 2 * BAND_LO * s, R.size);
      if (!(kb > 0)) continue;
      const h = k ? h1 : h0, g = k ? g1 : g0;
      let ze, cut, hn;
      if (R.v === 2) {
        // (shape 2: the cut eased out from full on the floor to none where the wall meets the ground, by how far up the wall it is (u, of the ground the bigger streams left, b): a round shoulder, the
        // ground's own relief kept on the upper walls, and no stream cutting a bench into a bigger valley's wall; the pieces of one size do not cut under each other (the lowest of them is kept).
        // The bed is held as version 3's is: a stream measured from the ground before any river (held to b down a wall, it would cut a broad bench at its bed's height along the big valley)
        const b = k ? r1 : r0;
        ze = Math.min(Math.max(z, g - R.hmax), g - 0.5);
        const cap = capOf(R, d, ze, s, t * L, t), u = W / Math.max(0.5, b - ze), su = 1 - smooth(0, 1, u);
        cut = Math.max(0, b - cap) * su;
        const fade = (1 - smooth(0.75 * R.hmax, R.hmax, W)) * kb * (yn ? keepAt(cut) : 1);
        hn = smin(h, b - cut * fade, 0.2 * Math.max(0, g - ze) * su * fade); // (where it meets what is there, a bigger valley's wall or a piece of its own, rounded: inside its own walls only)
        if (marks && !k) wall = Math.max(wall, smooth(1, 8, h - hn)); // (a valley's wall: the card draws its gullies to its size)
      } else {
        ze = Math.min(Math.max(z, g - R.hmax), g - 0.5); cut = h - smin(h, capOf(R, d, ze, s, t * L), R.sk);
        const fade = (1 - smooth(0.75 * R.hmax, R.hmax, W)) * kb * (yn ? keepAt(cut) : 1);
        hn = h - cut * fade;
      }
      if (k) h1 = hn;
      else {
        h0 = hn;
        if (marks && R.wet !== 0) {
          const m = (1 - smooth(R.cw, R.cw + 0.6 * s, d)) * smooth(0.15 * s, 0.6 * s, R.cw) * (1 - smooth(0.5, 3, hn - ze)) * kb; // (water only where the bed was cut down to)
          if (R.wet > 0) wet = Math.max(wet, m * R.wet); else dry = Math.max(dry, -m * R.wet);
        }
      }
    }
  }
  out.h0 = h0; out.h1 = h1; out.wet = wet; out.dry = dry; out.wall = wall;
  return out;
}
/** Whether the direction n lies on the face f's plane side (for the tools). */
export const onFace = (n, f) => !!projectToFace(n, f);
