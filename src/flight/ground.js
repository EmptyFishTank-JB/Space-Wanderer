// The ground near the eye, as a mesh: nested square grids on a face of a cube
// wrapped round the world (each one twice as coarse as the one inside it, out
// to past the horizon), every vertex lifted by the world's relief, the same
// function the wheels and the landing gear stand on. The grids are fixed to
// the world's surface and step as the eye moves, so the hills don't swim, and
// each grid's rim is pinned to the coarser grid outside it, so there are no
// cracks. Pure: no DOM.
import { onSystemLeft } from '../render/resource-life.js';
import { relief, standOf, wetAt, riverShare, v3 } from './world3d.js';
import { mix, mul, clamp01, noise3, hash } from '../render/gfx.js';
import { TEX_W, TEX_H, groundBiome } from '../render/celestial.js';

export const CELLS = 16; // cells along each side of each grid
const cache = new Map();

/** Which cube face a body-fixed direction lies on, and where on it. */
export function faceOf(n) {
  const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  const i = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
  const j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sign(n[i]) || 1;
  return { i, j, k, s, u: n[j] / a[i], v: n[k] / a[i] };
}
export function dirOn(F, u, v) {
  const d = [0, 0, 0];
  d[F.i] = F.s; d[F.j] = u; d[F.k] = v;
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/** The finest grid's cell (km) for an altitude: a power of two, so it steps rather than slides. */
export function baseCell(altKm) {
  const g = Math.min(4, Math.max(0.003, altKm * 0.06));
  return 2 ** Math.round(Math.log2(g));
}

/**
 * The grids round a body-fixed direction nb, for an eye altKm above the ground.
 * Each: { level, n (vertices per side), pos: Float64Array (body-fixed km, xyz),
 * h: Float32Array (relief km), dir: Float64Array, hole: [i0, i1, j0, j1] | null, memo }.
 */
export function groundGrids(body, nb, altKm) {
  // (asked twice a frame for the same eye, by the card's plan before the world's ball and by ground() after it: the second is the first's grids)
  const L = lastGrids;
  if (L && L.body === body && L.nb0 === nb[0] && L.nb1 === nb[1] && L.nb2 === nb[2] && L.alt === altKm && L.tv === body.terrainVersion && L.flats === (body.flats || []).length && L.ts === body.texSeed) return L.out.slice();
  const job = groundGridsGen(body, nb, altKm, false);
  for (;;) { const r = job.next(); if (r.done) { lastGrids = { body, nb0: nb[0], nb1: nb[1], nb2: nb[2], alt: altKm, tv: body.terrainVersion, flats: (body.flats || []).length, ts: body.texSeed, out: r.value }; return r.value.slice(); } }
}
let lastGrids = null;
/**
 * The grids an eye at nb will want (groundGrids' for it, the rims pinned), made a slice at a time until `until` (performance.now() ms) across calls: the list when done, else null. Asked each frame by the
 * card's ground for the eye half a second ahead (render-post.js groundAhead): the grids it will cross into are made and kept before the frame that needs them. A new place forgets the old job.
 */
export function groundGridsAhead(body, nb, altKm, until) {
  const F = faceOf(nb), g0 = baseCell(altKm), step = g0 / body.R;
  const key = `${body.texSeed ?? ''}:${body.id}:${body.terrainVersion || 1}:${F.i}${F.s}:${g0}:${Math.round(F.u / (2 * step))}:${Math.round(F.v / (2 * step))}`;
  if (!ahead || ahead.key !== key) ahead = { key, job: groundGridsGen(body, nb, altKm, false), out: null };
  if (ahead.out) return ahead.out;
  for (;;) { const r = ahead.job.next(); if (r.done) return (ahead.out = r.value); if (performance.now() >= until) return null; }
}
let ahead = null;
// a system left: the last grids and the look-ahead let go (each holds its world's body, and the body its caches: docs/crash-memory/README.md)
onSystemLeft(() => { lastGrids = null; ahead = null; });
/** The finest grid's place for an eye (its face, cell and lattice step): two eyes with the same are in the same grids. */
export function finestKey(body, nb, altKm) { const F = faceOf(nb), step = baseCell(altKm) / body.R; return `${F.i}${F.s}:${Math.round(F.u / (2 * step))}:${Math.round(F.v / (2 * step))}`; }
/**
 * groundGrids as a job: the same grids in the same order, handing the frame back after a few rows of each grid it has to make (a grid is 289 heights of the world's relief: 5 to 9 ms in one go). warm: only to have
 * the grids made and kept for the first frame that asks for them (world-prep.js), so the rim pinning is left to that frame. Returns the grids.
 */
export function* groundGridsGen(body, nb, altKm, warm = true) {
  const F = faceOf(nb);
  const g0 = baseCell(altKm);
  // (a water world's ground is its sea, and the few islets on it: no hills past the horizon to see over it to)
  const hor = Math.sqrt(2 * body.R * (Math.max(0, altKm) + standOf(body) * 1.6 + 0.3)) * 1.15;
  const out = [], bases = [];
  let prev = null;
  for (let L = 0; L < 18; L++) {
    const g = g0 * 2 ** L, step = g / body.R;
    if (step * CELLS / 2 > 0.9) break; // the grid would wrap too far round the cube
    const mu = Math.round(F.u / (2 * step)), mv = Math.round(F.v / (2 * step)), cu = mu * 2 * step, cv = mv * 2 * step;
    // (a body by its system too: p0 is a world's local name, the same in every system; and by its level ground's sites)
    const key = `${body.texSeed ?? ''}:${body.id}:${body.terrainVersion || 1}:${(body.flats || []).length}:${F.i}${F.s}:${g}:${cu.toFixed(9)}:${cv.toFixed(9)}`;
    let grid = cache.get(key);
    if (!grid) {
      grid = yield* buildGen(body, F, cu, cv, step, L, mu, mv, `${body.texSeed ?? ''}:${body.id}:${body.terrainVersion || 1}:${(body.flats || []).length}:${F.i}${F.s}:${g}`);
      cache.set(key, grid);
      if (cache.size > 160) cache.delete(cache.keys().next().value);
    }
    const hole = prev ? (() => { const i0 = Math.round((prev.cu - cu) / step) + CELLS / 4, j0 = Math.round((prev.cv - cv) / step) + CELLS / 4; return [i0, i0 + CELLS / 2, j0, j0 + CELLS / 2]; })() : null;
    out.push({ ...grid, hole, g }); bases.push(grid);
    prev = { cu, cv };
    if (g * CELLS / 2 >= hor) break;
  }
  if (warm) return out;
  // pin each grid's rim to the next one out: its in-between rim vertices onto the coarser edge
  for (let k = 0; k < out.length - 1; k++) out[k] = stitched(out[k], bases[k]);
  return out;
}

/**
 * The grids of the ground under an eye (and what the first frame that draws them asks of them: the sea and river bits of each) made ahead of it, a slice at a time until `until` (a performance.now() time, ms):
 * true when everything is made. Anything made is kept (the grid cache, the vertex caches), so a call that runs out of time loses nothing, and the next picks up where it stopped. Called by world-prep.js
 * while the eye is still above the altitude where the ground takes over (the first frame of the handoff made 7 rings of 289 heights in one go: docs/perf/cpu-hotspots/).
 */
export function warmGround(body, nb, altKm, until) {
  const job = groundGridsGen(body, nb, altKm, true);
  let grids;
  for (;;) { const r = job.next(); if (r.done) { grids = r.value; break; } if (performance.now() >= until) return false; }
  for (const g of grids) {
    if (body.seas && !g.memo[0]) { groundMemo(body, g, 1e3); if (performance.now() >= until) return false; }
  }
  return true;
}

/**
 * A level's vertices' heights, by their place on the level's lattice (the face's coordinates in whole steps): a grid that the eye's move has shifted by a cell or two shares most of its
 * vertices with the one it replaces, and the world's relief (six noises a vertex on a world without plates) was most of what a rebuild cost, a few milliseconds each, one or two a frame
 * at low flight speed. Kept by level, the oldest let go past VERTEX_CAP a level. A height is the same whichever grid asks for it (the vertex's place is worked out from its lattice
 * numbers, not from the grid's middle), so the mesh does not depend on the path the eye took.
 */
const vertexCache = new Map(), wetCache = new Map();
export const VERTEX_CAP = 6000;
const LAT = 8388608; // (2^23: lattice numbers are offset by it so that the key is one number)
/** A lattice point of a grid's level, by its place in the grid (i, j in cells from its corner, outside 0..CELLS too): [its direction, the world's relief there (km)], the height from the level's kept ones. */
export function latticeVertex(body, g, i, j) {
  const I = 2 * g.mu + i - CELLS / 2, J = 2 * g.mv + j - CELLS / 2, d = dirOn(g.F, I * g.step, J * g.step), V = g.lkey ? vertexCache.get(g.lkey) : null;
  if (!V) return [d, relief(body, d)];
  const vk = (I + LAT) * 16777216 + (J + LAT);
  let hh = V.get(vk);
  if (hh === undefined) { hh = relief(body, d); V.set(vk, hh); }
  return [d, hh];
}
function* buildGen(body, F, cu, cv, step, level, mu, mv, lkey) {
  const n = CELLS + 1, pos = new Float64Array(n * n * 3), h = new Float32Array(n * n), dir = new Float64Array(n * n * 3);
  let V = vertexCache.get(lkey);
  if (!V) { V = new Map(); vertexCache.set(lkey, V); if (vertexCache.size > 96) vertexCache.delete(vertexCache.keys().next().value); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (i === 0 && (j & 3) === 3) yield; // (every four rows: a slice for world-prep's warm-up)
    const I = 2 * mu + i - CELLS / 2, J = 2 * mv + j - CELLS / 2, d = dirOn(F, I * step, J * step), vk = (I + LAT) * 16777216 + (J + LAT);
    let hh = V.get(vk);
    if (hh === undefined) {
      hh = relief(body, d); V.set(vk, hh);
      if (V.size > VERTEX_CAP) { let k = 0; for (const key of V.keys()) { V.delete(key); if (++k >= VERTEX_CAP / 4) break; } }
    }
    const r = body.R + hh, o = (j * n + i) * 3;
    pos[o] = d[0] * r; pos[o + 1] = d[1] * r; pos[o + 2] = d[2] * r;
    dir[o] = d[0]; dir[o + 1] = d[1]; dir[o + 2] = d[2];
    h[j * n + i] = hh;
  }
  return { level, n, pos, h, dir, cu, cv, F, step, mu, mv, lkey, memo: {} }; // (memo: what render.js ground() works out for a grid once, by how near the eye is: its sea and river vertices and its colors)
}

function stitched(grid, base = null) {
  // (the pinned rim depends on the grid's own vertices alone: worked out once and kept with the cached grid, not every frame)
  if (base && base.stitchedPos) return { ...grid, pos: base.stitchedPos, stitched: true };
  const n = grid.n, pos = grid.pos.slice();
  if (base) base.stitchedPos = pos;
  const mid = (a, b, c) => { for (let q = 0; q < 3; q++) pos[a * 3 + q] = (grid.pos[b * 3 + q] + grid.pos[c * 3 + q]) / 2; };
  for (let i = 1; i < n - 1; i += 2) {
    mid(i, i - 1, i + 1); // the near edge
    mid((n - 1) * n + i, (n - 1) * n + i - 1, (n - 1) * n + i + 1); // the far edge
    mid(i * n, (i - 1) * n, (i + 1) * n); // the left
    mid(i * n + n - 1, (i - 1) * n + n - 1, (i + 1) * n + n - 1); // the right
  }
  return { ...grid, pos, stitched: true };
}

/** The second grain's scale (a fraction of the first's tile) and the turns a cell may give it (render.js ground(); the card's twin, gpu-ground.js, lays the same). */
export const BROAD_K = 1 / 3.7, BROAD_TURN = [0.41, 1.13, 2.0, 2.72, 3.6, 5.3];

/**
 * What one grid keeps for a given nearness of the eye (render.js ground() and the card's twin gpu-ground.js share it): which vertices are in the sea or a river (a face all in
 * the sea isn't drawn as land), the colors worked out so far, by how near the eye is (the near rings take more noise: nearAlt, km over the ground). Kept on the grid.
 */
export function groundMemo(body, g, nearAlt) {
  const n = g.n, mkey = (nearAlt < 4 ? 1 : 0) + (nearAlt < 6 ? 2 : 0), M = g.memo[mkey] ??= { sea: null, river: null, cols: new Array(n * n) };
  const ocean = body.b.type === 'water_world', alive = body.b.type === 'earth_like';
  const fresh = !M.sea, sea = M.sea ??= new Uint8Array(n * n), river = M.river ??= new Uint8Array(n * n);
  if (body.seas && fresh) {
    // (a vertex's water and river bits are the same whichever grid holds it: kept by its place on the level's lattice as its height is, so a grid the eye has shifted works out only its new edge)
    let W = g.lkey ? wetCache.get(g.lkey) : null;
    if (g.lkey && !W) { W = new Map(); wetCache.set(g.lkey, W); if (wetCache.size > 96) wetCache.delete(wetCache.keys().next().value); }
    for (let i = 0; i < n * n; i++) {
      if (ocean) { if (!(g.h[i] > 0)) sea[i] = 1; continue; } // (a water world's sea, but where its coast's islets stand out of it)
      const wk = W ? (2 * g.mu + (i % n) - CELLS / 2 + LAT) * 16777216 + (2 * g.mv + ((i / n) | 0) - CELLS / 2 + LAT) : 0, got = W ? W.get(wk) : undefined;
      if (got !== undefined) { sea[i] = got & 1; river[i] = got >> 1; continue; }
      const d = [g.dir[i * 3], g.dir[i * 3 + 1], g.dir[i * 3 + 2]];
      if (wetAt(body, d)) sea[i] = 1;
      else if (alive) { // rivers: a world with drainage (terrain.js) has its real ones, wobbled at the ground's own scale so the banks wind; else noise winding through the low land
        const rs = riverShare(body, d);
        if (rs >= 0) { if (rs + 0.35 * (noise3(d[0] * body.R / 1.2, d[1] * body.R / 1.2, d[2] * body.R / 1.2, 26) - 0.5) > 0.5) river[i] = 1; }
        else if (g.h[i] / (body.relief * 1.6 + 0.01) < 0.12 && Math.abs(noise3(d[0] * body.R / 3, d[1] * body.R / 3, d[2] * body.R / 3, 25) - 0.5) < 0.014) river[i] = 1;
      }
      if (W) { W.set(wk, sea[i] | (river[i] << 1)); if (W.size > VERTEX_CAP) { let q = 0; for (const key of W.keys()) { W.delete(key); if (++q >= VERTEX_CAP / 4) break; } } }
    }
  }
  return M;
}

/**
 * How far the nearest sea is from the eye (km), by the rings' own vertices: the distance to the nearest sea vertex of any ring less that ring's cell (the vertex stands for its cell), 0 at the least; Infinity where no
 * ring holds any. A ring runs out to the horizon and past it, so the ground's mesh is what stands between the eye and any water in sight. The card's wind sea reads it (render-post.js seaOnCard): its waves
 * are under a pixel at some kilometers, so far water is not worked out each frame (gpu-sea-draw.js sendWind). Each ring's sea vertices are listed once (its memo's sea bits are the same each frame). eyeB: the eye in the body's frame (km).
 */
export function seaDistance(body, grids, eyeB, nearAlt) {
  if (!body.seas) return Infinity;
  let best = Infinity;
  for (const g of grids) {
    const M = groundMemo(body, g, nearAlt);
    if (!M.wetIdx) { const w = []; for (let i = 0; i < M.sea.length; i++) if (M.sea[i]) w.push(i); M.wetIdx = Int32Array.from(w); }
    const P = g.pos, w = M.wetIdx;
    let d2 = Infinity;
    for (let q = 0; q < w.length; q++) { const i = w[q] * 3, dx = P[i] - eyeB[0], dy = P[i + 1] - eyeB[1], dz = P[i + 2] - eyeB[2], d = dx * dx + dy * dy + dz * dz; if (d < d2) d2 = d; }
    if (d2 < Infinity) best = Math.min(best, Math.max(0, Math.sqrt(d2) - g.g));
  }
  return best;
}

/** The color of a grid's vertex i (memoed in M.cols): the map's color varied on the ground's own scales; a shore's sand, a water world's coral rock, a river's blue. tex: the world's texture. */
export function groundColor(body, tex, g, M, nearAlt, i) {
  const cols = M.cols, sea = M.sea, river = M.river, n = g.n, ocean = body.b.type === 'water_world', [e1, e2, ax] = body.basis;
  if (cols[i]) return cols[i];
  const d = [g.dir[i * 3], g.dir[i * 3 + 1], g.dir[i * 3 + 2]];
  const lat = Math.asin(Math.max(-1, Math.min(1, v3.dot(d, ax)))), lon = Math.atan2(v3.dot(d, e2), v3.dot(d, e1));
  let fu = ((lon / (Math.PI * 2)) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  const fv = Math.max(0, Math.min(TEX_H - 1, Math.round((lat / Math.PI + 0.5) * (TEX_H - 1))));
  const o3 = (fv * TEX_W + (fu | 0)) * 3;
  const gb = tex.clim ? groundBiome(tex, lat, lon, g.h[i]) : null; // (a world with a climate: its biome at the ground's own height)
  const base = gb || [tex.data[o3], tex.data[o3 + 1], tex.data[o3 + 2]];
  // the map's color, varied on the ground's own scales: patches, streaks, grit; lighter up high
  const hk = clamp01(0.5 + g.h[i] / (body.relief * 1.6 + 0.01));
  // and close up, grit at a few tens of meters, so the ground has a grain to it
  const fine = nearAlt < 4 ? 0.12 * (noise3(d[0] * body.R * 40, d[1] * body.R * 40, d[2] * body.R * 40, 24) - 0.5) : 0;
  // and the macro variation the grain can't give: broad patches at a few hundred meters and a few tens, lighter or darker and warmer or cooler,
  // so no stretch of ground is one tone (for the near rings only: further out the map's own colors carry it)
  let mk = 1, wk = 0;
  if (nearAlt < 6) {
    const m1 = noise3(d[0] * body.R * 3.1, d[1] * body.R * 3.1, d[2] * body.R * 3.1, 41), m2 = noise3(d[0] * body.R * 27, d[1] * body.R * 27, d[2] * body.R * 27, 42), m3 = noise3(d[0] * body.R * 9, d[1] * body.R * 9, d[2] * body.R * 9, 43);
    mk = 1 + 0.28 * (m1 - 0.5) + (g.g < 0.02 ? 0.22 * (m2 - 0.5) : 0); // (the finer patches only where the mesh's cells are finer than they are) wk = (m3 - 0.5) * 0.2;
  }
  const al = 0.78 + 0.34 * noise3(d[0] * 700, d[1] * 700, d[2] * 700, 21) + 0.22 * (noise3(d[0] * 6000, d[1] * 6000, d[2] * 6000, 22) - 0.5) + 0.1 * (noise3(d[0] * 40000, d[1] * 40000, d[2] * 40000, 23) - 0.5) + fine;
  // a shore's sand where the land goes under the water; a water world's islets, sand and dark coral rock
  if (sea[i]) return (cols[i] = mul([176, 162, 124], 0.75 + 0.25 * al));
  if (ocean) return (cols[i] = mul(mix([52, 60, 58], [176, 150, 104], clamp01(noise3(d[0] * body.R * 9, d[1] * body.R * 9, d[2] * body.R * 9, 27) * 1.4 - 0.1)), 0.7 + 0.3 * al));
  if (river[i]) return (cols[i] = mul([60, 110, 150], 0.95));
  // dust in hollows: where the ground lies below the mean of its four neighbors, a fine pale dust has settled, smoothing the colors
  // and evening out the grain; the ground's higher parts are more bared rock
  const ix = i % n, iy = (i / n) | 0;
  let hollow = 0;
  if (nearAlt < 6 && g.level < 3 && ix > 0 && iy > 0 && ix < n - 1 && iy < n - 1) hollow = clamp01(((g.h[i - 1] + g.h[i + 1] + g.h[i - n] + g.h[i + n]) / 4 - g.h[i]) / (g.g * 0.06 + 1e-9));
  let c = mul(base, (0.7 + 0.5 * hk) * al * mk);
  if (wk) c = [c[0] * (1 + wk), c[1], c[2] * (1 - wk)];
  if (hollow > 0) c = mix(c, mul(mix(base, [214, 198, 168], 0.45), (0.8 + 0.4 * hk) * mk), hollow * 0.25);
  return (cols[i] = c);
}

/** One cell's own way of laying the grain: turned or mirrored by quarter turns, shifted, with the second grain's matrix (render.js ground()): cell ci, cj of grid g (its first cell at cellI0 + ci). */
export function cellTransform(body, g, ci, cj) {
  const step = g.g / body.R, half = CELLS / 2, cellI0 = Math.round(g.cu / step) - half, cellJ0 = Math.round(g.cv / step) - half, lvlSeed = Math.round(Math.log2(g.g * 1000)) * 31 + 7;
  const h = hash(cellI0 + ci, cellJ0 + cj, lvlSeed), h2 = hash(cellJ0 + cj, cellI0 + ci, lvlSeed + 5), k = Math.floor(h * 8), a2 = BROAD_TURN[Math.floor(h2 * BROAD_TURN.length)];
  const c2 = Math.cos(a2) * BROAD_K, s2 = Math.sin(a2) * BROAD_K;
  return { sw: k & 1, fu: k & 2, fv: k & 4, ou: h2 * 64, ov: h * 64, m: [c2, -s2, s2, c2, h * 97, h2 * 61] };
}
