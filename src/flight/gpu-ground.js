// The near ground on the graphics card (the GPU roadmap's races stage 3: render.js ground() and detail(), drawn where the eye is low over a rocky or a living world: racing on a
// raceway or a circuit, the rover among rocks, flying low). Pure, so it's tested in Node: the shaders are gpu-ground-glsl.js's, the WebGL2 calls gpu-ground-draw.js's.
//
// WHAT THE PROCESSOR DOES. ground() takes the nested grids of ground.js (every ring a 16 x 16 grid of cells, each twice the cell of the one inside it, the vertices lifted by relief(), the
// same function the wheels, the landing gear and the race deck stand on), colors each vertex (the world's map varied by noise: ground.js groundColor), then for every triangle works
// out one flat light (the star through `sunSoft`'s feathered terminator, the racers' lamps, the air's haze toward the star) and rasterizes it with a grain laid on it by the ring's own
// meters (a first grain and a second, broader one over it). detail() scatters boulders, stones and plants over the relief from the world's seed, and draws them facet by facet.
//
// WHAT THE CARD DOES. The same triangles, in the one GPU frame (src/render/gpu/frame.js), drawn by depth with the picture the processor had drawn so far (the sky, the stars, the world's
// ball past the horizon, the ships and stations drawn before), and read by the models and the rest after, so a racer, a gate or a dome stands on the card's ground and cuts it exactly:
//   - the MESH is the processor's grids, uploaded once with the grid they belong to (the cache of ground.js keeps a grid while the eye stays near it; each triangle's corners, its
//     normal, the albedo the processor's per-vertex colors, the slope's rock and the scree give it, its cell's grain turn: `staticTris`) and only the frame's numbers go up each
//     frame: a record of three texels a triangle for the grain's phase (a thing to work out in float64: the grain is laid by meters from the world's own origin, and a float32 on the
//     card would lose it a few km out) and whether the triangle is drawn (the hole the finer ring leaves, the processor's back-face test), a block of the light, the haze and the lamps.
//     One instanced draw call for every ring.
//   - the LIGHT is the processor's per triangle, in the vertex shader (`sunSoft`, the starlight floor, the lamps' cone and range, the haze toward the star), the GRAIN per pixel in the
//     fragment shader (the same two textures, read nearest by the same texel as `Raster.tri` reads them).
//   - the ROCKS and PLANTS are instances: one draw each. A rock is its cell's seeded shape (rocks.js rockOf, the facets the wheels stand on), put in a table once; an instance is where it
//     stands (the cell's own seeded place, the processor's `detail()` finds them) and its colors. A plant's few triangles come from its instance alone.
// Nothing here is 320 x 180: the picture's size and focal length are the caller's (the grain's tile is chosen from the focal length, as the processor chooses it).
//
// WATER (GPU stage 3b, job 1): a ring with a sea or river vertex is the card's too: the shore's water side sunk as render.js ground() sinks it, the all-water triangles left to the sea's pass, each
// triangle's corner water bits handed to the shader, which lays a river's water and the shore's wet sand per pixel (the card's own look: gpu-ground-glsl.js WATER_LOOK).
// WHAT STAYS THE PROCESSOR'S (canDrawGround says why, stats.gpuGround.reason): more lamps than the block holds, a frame the card can't take. The herds grazing (animated beasts) are drawn by the
// processor into the frame's opaque layer. The processor's frame is the fallback in every case, the same bytes as before.
import { CELLS, groundMemo, groundColor, cellTransform, faceOf, dirOn, latticeVertex } from './ground.js';
import { seaBedAt, bedDepthM, riverShare, relief } from './world3d.js';
import { GRAIN, grainFor, grainBroad } from './grain.js';
import { mix, mul, clamp01 } from '../render/gfx.js';

/** Triangles a ring: two a cell. */
export const TRIS = CELLS * CELLS * 2;
/** Texels a triangle holds in the static table (corners, normal, radial, albedo, the second grain's matrix) and in the frame's record. */
export const STAT_TEXELS = 17, DYN_TEXELS = 3; // (texels 7 to 11 are the crisp look's: the corners' heights, river shares and normals; 12 to 16 the seamless look's: the heights, normals and river shares the ring morphs to, and the corners' places in the ring)
/** Vertices a side of a ring. */
export const GN = CELLS + 1;
/** The rings the block holds (a ring a power of two of the cell: 13 or 14 in practice; 16 rows of triangles fit the card's smallest texture, 8192), the lamps (SEA_LAMP.max: the same racers' lamps), the rocks and plants a frame, the rock shapes the table holds. */
export const MAX_GRIDS = 16, MAX_LAMPS = 8, MAX_ROCKS = 4096, MAX_PLANTS = 4096, MAX_SHAPES = 1536;
/** The static layers the card keeps (grids with their triangles' data). More than a frame needs (one a ring): the rest keep a grid the eye has just left. */
export const LAYERS = 64;
/** A rock shape's row in the table (texels): up to 17 corners, 32 tints, a header. */
export const SHAPE_W = 64, SHAPE_TINT = 17, SHAPE_HEAD = 49;
/** Texels an instance holds in the rocks' and plants' tables. */
export const INST_TEXELS = 5;
/** The facets a rock's draw call holds an instance for: a boulder's 3 x 8 near facets (N is 5 to 8). */
export const MAX_FACETS = 24;

/** The block's layout (vec4 indexes), the card's `uG`. The shaders' #defines are made from this (SH_NAME). */
// (BAS1..3: the world's map frame; MAPK: the maps' flags and the relief in meters; ROCK: the bare rock's color; the crisp look's own, gpu-ground-glsl.js; AER0..3: the ball's aerial perspective, aerial-glsl.js)
const L = ['VIEW', 'CF', 'CR', 'CU', 'LB', 'HZ', 'HZC', 'LAND', 'NL', 'BAS1', 'BAS2', 'BAS3', 'MAPK', 'ROCK', 'AER0', 'AER1', 'AER2', 'AER3', 'GRIDS'];
export const SH = {};
L.forEach((n, i) => { SH[n] = i; });
SH.GRIDS = L.indexOf('GRIDS');
SH.LAMPS = SH.GRIDS + MAX_GRIDS; // two vec4 each (p, range; d, k)
SH.RING = SH.LAMPS + 2 * MAX_LAMPS; // (three vec4s a ring, the crisp look's: the ring's middle as a direction and 1 / its radius, its noise lattice cell, its offset in it)
SH.MORPH = SH.RING + 3 * MAX_GRIDS; // (a vec4 a ring, the seamless look's: the eye's place in the ring's cells (u, v), the height in its cells where the ring is the finest, its cell in meters)
SH.N = SH.MORPH + MAX_GRIDS;
export const GROUND_VEC4 = SH.N;
export const GROUND_FLOATS = SH.N * 4;

/** Where the grain's tile is chosen (render.js ground(): the triangle's nearest corner's distance, two pixels to a texel, a power of two), as one function both read. */
const POW2 = Float64Array.from({ length: 129 }, (_, k) => 2 ** (k - 64)); // (2 to the -64 .. 64: a table read for the power, the same numbers)
const pow2 = (v) => { const e = Math.round(Math.log2(v)); return e >= -64 && e <= 64 ? POW2[e + 64] : 2 ** e; };
export const tileFor = (dm, focal, ringTile) => Math.max(0.5, Math.min(ringTile, pow2((2 * GRAIN * Math.max(0.5, dm)) / focal)));
/** a mod 64, held to 0..64: a grain's texel is the whole part of this, and the grain wraps there. */
const m64 = (x) => ((x % 64) + 64) % 64;
const BLACK = [0, 0, 0];

/** What the card needs to know of a grid's triangles that never changes with the eye: the static table's texels, and the arrays the frame's records are made from. Kept with the grid. */
export function staticTris(body, tex, g, nearAlt, rockC, crisp = false, seabed = false) {
  const job = staticTrisGen(body, tex, g, nearAlt, rockC, crisp, seabed);
  for (;;) { const r = job.next(); if (r.done) return r.value; }
}
/** staticTris as a job handing the frame back after each row of cells (a ring's statics are a few milliseconds: made ahead of the eye a slice a frame, statics ahead below); the same table. */
export function* staticTrisGen(body, tex, g, nearAlt, rockC, crisp = false, seabed = false) {
  const n = g.n, M = groundMemo(body, g, nearAlt), sea = M.sea, river = M.river, T = new Float32Array(TRIS * STAT_TEXELS * 4);
  const c = (n >> 1) * n + (n >> 1), Pc = [g.pos[c * 3], g.pos[c * 3 + 1], g.pos[c * 3 + 2]];
  const S = { Pc, T, idx: new Uint16Array(TRIS * 3), nn: new Float64Array(TRIS * 3), cell: new Uint16Array(TRIS * 2), tf: new Array(TRIS), skip: new Uint8Array(TRIS), disp: new Float64Array(TRIS * 9), wet: false, seaTris: 0, riverTris: 0 };
  // (the crisp look: the corners' real heights, river shares and smooth normals; a shore's water side sunk to the sea's real floor, so the coast is the terrain's own contour across a cell)
  const CV = crisp ? crispVerts(body, g, M, Pc, seabed) : null;
  S.ring = ringOf(Pc);
  let t = 0, o = 0; // (o: the triangle's row in T, which put writes at; made once, not for every triangle)
  const put = (k, x, y, z, w = 0) => { T[o + k * 4] = x; T[o + k * 4 + 1] = y; T[o + k * 4 + 2] = z; T[o + k * 4 + 3] = w; };
  // (the corners and the face's numbers in locals, not an array each: a ring's table is made as the eye moves, a slice a frame; the same sums in the same order, so the same table)
  const pos = g.pos, dir = g.dir, gh = g.h, disp = S.disp, CVd = CV && CV.depth;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (i === 0 && j > 0) yield; // (a row of cells a slice)
    const a = j * n + i, b = a + 1, cc = a + n + 1, d = a + n;
    let tf = null;
    for (let half = 0; half < 2; half++) {
      const p = a, q = half ? cc : b, s = half ? d : cc;
      const anySea = sea[p] || sea[q] || sea[s], anyRiver = river[p] || river[q] || river[s];
      if (anySea || anyRiver) S.wet = true;
      // (all water: the sea's pass draws it, no land here: the processor leaves the triangle out)
      // (with the seabed the sea's own triangles are the floor, drawn below the water: the sea pass is nearer everywhere, so they show only to an eye under it)
      if (sea[p] && sea[q] && sea[s] && !(seabed && CV)) { S.skip[t] = 1; S.idx[t * 3] = p; S.idx[t * 3 + 1] = q; S.idx[t * 3 + 2] = s; S.cell[t * 2] = i; S.cell[t * 2 + 1] = j; t++; continue; }
      // the shore: its water's side sunk below the lowest trough, as deep as its dry side stands (so the water meets the land about halfway across): render.js ground()
      const sink = anySea ? Math.max(6, (Math.max(sea[p] ? 0 : gh[p], sea[q] ? 0 : gh[q], sea[s] ? 0 : gh[s]) || 0) * 1000) : 0;
      let Ax = (pos[p * 3] - Pc[0]) * 1000, Ay = (pos[p * 3 + 1] - Pc[1]) * 1000, Az = (pos[p * 3 + 2] - Pc[2]) * 1000;
      let Bx = (pos[q * 3] - Pc[0]) * 1000, By = (pos[q * 3 + 1] - Pc[1]) * 1000, Bz = (pos[q * 3 + 2] - Pc[2]) * 1000;
      let Cx = (pos[s * 3] - Pc[0]) * 1000, Cy = (pos[s * 3 + 1] - Pc[1]) * 1000, Cz = (pos[s * 3 + 2] - Pc[2]) * 1000;
      if (sea[p]) { const sk = CVd ? CVd[p] : sink, x = -dir[p * 3] * sk, y = -dir[p * 3 + 1] * sk, z = -dir[p * 3 + 2] * sk; Ax += x; Ay += y; Az += z; disp[t * 9] = x; disp[t * 9 + 1] = y; disp[t * 9 + 2] = z; }
      if (sea[q]) { const sk = CVd ? CVd[q] : sink, x = -dir[q * 3] * sk, y = -dir[q * 3 + 1] * sk, z = -dir[q * 3 + 2] * sk; Bx += x; By += y; Bz += z; disp[t * 9 + 3] = x; disp[t * 9 + 4] = y; disp[t * 9 + 5] = z; }
      if (sea[s]) { const sk = CVd ? CVd[s] : sink, x = -dir[s * 3] * sk, y = -dir[s * 3 + 1] * sk, z = -dir[s * 3 + 2] * sk; Cx += x; Cy += y; Cz += z; disp[t * 9 + 6] = x; disp[t * 9 + 7] = y; disp[t * 9 + 8] = z; }
      const e1x = Bx - Ax, e1y = By - Ay, e1z = Bz - Az, e2x = Cx - Ax, e2y = Cy - Ay, e2z = Cz - Az;
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const dpx = dir[p * 3], dpy = dir[p * 3 + 1], dpz = dir[p * 3 + 2];
      if (nx * dpx + ny * dpy + nz * dpz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const slope = nx * dpx + ny * dpy + nz * dpz;
      tf ??= cellTransform(body, g, i, j);
      // the albedo as the processor works it (render.js ground()): the corners' colors, the bare rock on a steep face, the scree where it steepens
      // (the crisp look takes its color per pixel, from the maps: no per-vertex color is worked out)
      let col = BLACK;
      if (!CV) {
        col = mix(mix(groundColor(body, tex, g, M, nearAlt, p), groundColor(body, tex, g, M, nearAlt, q), 0.5), groundColor(body, tex, g, M, nearAlt, s), 0.33);
        if (slope < 0.82) col = mix(col, rockC, clamp01((0.82 - slope) * 3));
        if (slope < 0.95 && slope >= 0.82) col = mul(mix(col, rockC, 0.3), 0.8 + 0.4 * (((tf.ou / 64) + (q === b ? 0 : 0.37)) % 1));
      }
      // the corners' water, one bit each (the first three the river's, the next three the sea's): the card's own look reads them per pixel (a river's water, the shore's wet sand); the processor's flat river is the first's
      const bits = (river[p] ? 1 : 0) | (river[q] ? 2 : 0) | (river[s] ? 4 : 0) | (sea[p] ? 8 : 0) | (sea[q] ? 16 : 0) | (sea[s] ? 32 : 0);
      if (anySea) S.seaTris++;
      if (anyRiver) S.riverTris++;
      o = t * STAT_TEXELS * 4;
      put(0, Ax, Ay, Az, i); put(1, Bx, By, Bz, j); put(2, Cx, Cy, Cz, bits);
      put(3, nx, ny, nz); put(4, dpx, dpy, dpz); put(5, col[0], col[1], col[2]); put(6, tf.m[0], tf.m[1], tf.m[2], tf.m[3]);
      if (CV) {
        put(7, CV.hD[p], CV.hD[q], CV.hD[s], 0); put(8, CV.rs[p], CV.rs[q], CV.rs[s], 0);
        put(9, CV.nv[p * 3], CV.nv[p * 3 + 1], CV.nv[p * 3 + 2]); put(10, CV.nv[q * 3], CV.nv[q * 3 + 1], CV.nv[q * 3 + 2]); put(11, CV.nv[s * 3], CV.nv[s * 3 + 1], CV.nv[s * 3 + 2]);
        // (the seamless look's: the heights and normals the corners morph to, the ring's coarser lattice's own, and where in the ring each corner is)
        put(12, CV.hTD[p], CV.hTD[q], CV.hTD[s], 0); put(16, CV.rT[p], CV.rT[q], CV.rT[s], 0);
        put(13, CV.nT[p * 3], CV.nT[p * 3 + 1], CV.nT[p * 3 + 2], p); put(14, CV.nT[q * 3], CV.nT[q * 3 + 1], CV.nT[q * 3 + 2], q); put(15, CV.nT[s * 3], CV.nT[s * 3 + 1], CV.nT[s * 3 + 2], s);
      }
      S.idx[t * 3] = p; S.idx[t * 3 + 1] = q; S.idx[t * 3 + 2] = s;
      S.nn[t * 3] = nx; S.nn[t * 3 + 1] = ny; S.nn[t * 3 + 2] = nz;
      S.cell[t * 2] = i; S.cell[t * 2 + 1] = j; S.tf[t] = tf;
      t++;
    }
  }
  return S;
}

/** A ring's constants for the crisp look's noise and map lookups, in float64 and handed small: its middle's direction and 1 / its radius (m), the lattice cell (1024 m, taken mod 4096) it is in and where in that cell. */
export function ringOf(Pc) {
  const m = [Pc[0] * 1000, Pc[1] * 1000, Pc[2] * 1000], r = Math.hypot(m[0], m[1], m[2]) || 1;
  const k = m.map((v) => Math.floor(v / 1024)), off = m.map((v, z) => v - k[z] * 1024);
  return { dir: [m[0] / r, m[1] / r, m[2] / r], invR: 1 / r, K: k.map((v) => ((v % 4096) + 4096) % 4096), off };
}

/**
 * The crisp look's per-vertex data of a grid: height in meters above the sea (a sea vertex beside land at the sea's real floor, so the coast is the terrain's own contour), the river's share
 * (the drainage's own where the world has it, else the vertex's river bit), the smooth normal (from the mesh as drawn, central differences), and how deep each shore vertex is sunk (m, null where
 * the world has no plates and the old sink serves).
 */
export function crispVerts(body, g, M, Pc = null, seabed = false) {
  const n = g.n, N = n * n, sea = M.sea, river = M.river, h = new Float32Array(N), rs = new Float32Array(N), depth = body.seas && (seabed || body.type !== 'water_world') ? new Float64Array(N) : null;
  const alive = body.b && body.b.type === 'earth_like', bed = depth && seaBedAt(body, [g.dir[0], g.dir[1], g.dir[2]]) != null;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i;
    if (sea[v]) {
      let shore = false;
      for (let dj = -1; dj <= 1 && !shore; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < n && y < n && !sea[y * n + x]) { shore = true; break; } }
      let d = 6;
      // (the seabed: every sea vertex at the floor's real depth, a shelf's meters to the deep's kilometers: world3d.js bedDepthM)
      if (seabed && depth) d = bedDepthM(body, [g.dir[v * 3], g.dir[v * 3 + 1], g.dir[v * 3 + 2]], true) ?? 6;
      else if (shore && bed) { const b = seaBedAt(body, [g.dir[v * 3], g.dir[v * 3 + 1], g.dir[v * 3 + 2]]); d = Math.max(1.5, Math.min(3000, -b * 1000)); }
      if (depth) depth[v] = d;
      h[v] = -d;
    } else {
      h[v] = g.h[v] * 1000;
      if (alive) { const r = riverShare(body, [g.dir[v * 3], g.dir[v * 3 + 1], g.dir[v * 3 + 2]]); rs[v] = r >= 0 ? r : river[v] ? 1 : 0; } else rs[v] = river[v] ? 1 : 0;
    }
  }
  // (the seabed's stitched rim: a ring's odd rim vertices are pinned to the middle of the two even ones beside them (ground.js stitched), so the sunk floor there is the mean of their depths, where the coarser
  // ring's edge runs: else a crack the width of the depth between the two rings, which an eye under the water sees as a dark band)
  if (seabed && depth && g.stitched) {
    const D = (x) => (sea[x] ? depth[x] : 0), pin = (v, a, b) => { if (sea[v]) { depth[v] = (D(a) + D(b)) / 2; h[v] = -depth[v]; } };
    for (let k = 1; k < n - 1; k += 2) { pin(k, k - 1, k + 1); pin((n - 1) * n + k, (n - 1) * n + k - 1, (n - 1) * n + k + 1); pin(k * n, (k - 1) * n, (k + 1) * n); pin(k * n + n - 1, (k - 1) * n + n - 1, (k + 1) * n + n - 1); }
  }
  // (the mesh's points as drawn, to the grid's own middle: the corners' heights over the sea-level mesh the grid holds)
  const P = new Float64Array(N * 3);
  for (let v = 0; v < N; v++) { const dh = (h[v] - g.h[v] * 1000) / 1000; for (let z = 0; z < 3; z++) P[v * 3 + z] = (g.pos[v * 3 + z] + g.dir[v * 3 + z] * dh) * 1000; }
  const nv = new Float32Array(N * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i, x0 = j * n + Math.max(0, i - 1), x1 = j * n + Math.min(n - 1, i + 1), y0 = Math.max(0, j - 1) * n + i, y1 = Math.min(n - 1, j + 1) * n + i;
    const ax = P[x1 * 3] - P[x0 * 3], ay = P[x1 * 3 + 1] - P[x0 * 3 + 1], az = P[x1 * 3 + 2] - P[x0 * 3 + 2], bx = P[y1 * 3] - P[y0 * 3], by = P[y1 * 3 + 1] - P[y0 * 3 + 1], bz = P[y1 * 3 + 2] - P[y0 * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1, up = nx * g.dir[v * 3] + ny * g.dir[v * 3 + 1] + nz * g.dir[v * 3 + 2] < 0 ? -1 : 1;
    nv[v * 3] = (nx / l) * up; nv[v * 3 + 1] = (ny / l) * up; nv[v * 3 + 2] = (nz / l) * up;
  }
  // the SEAMLESS look's targets: where each vertex goes as the ring gives way to the coarser one (its odd vertices at the middle of the two even ones a coarser cell's edge or diagonal joins), the surface and the
  // normals the coarser ring itself has there. A ring's vertices fully morphed are exactly the coarser ring's triangles (the same lattice, the same diagonals), so a vertex slides into its new height
  // instead of popping (CDLOD's geomorphing). The pinned rim of a stitched ring is already there.
  const hT = new Float32Array(N), rT = new Float32Array(N), at = (i, j) => h[j * n + i], rat = (i, j) => rs[j * n + i];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i, oi = i & 1, oj = j & 1;
    if ((!oi && !oj) || ((i === 0 || j === 0 || i === n - 1 || j === n - 1) && g.stitched)) { hT[v] = h[v]; rT[v] = rs[v]; }
    else if (oi && !oj) { hT[v] = (at(i - 1, j) + at(i + 1, j)) / 2; rT[v] = (rat(i - 1, j) + rat(i + 1, j)) / 2; }
    else if (!oi && oj) { hT[v] = (at(i, j - 1) + at(i, j + 1)) / 2; rT[v] = (rat(i, j - 1) + rat(i, j + 1)) / 2; }
    else { hT[v] = (at(i - 1, j - 1) + at(i + 1, j + 1)) / 2; rT[v] = (rat(i - 1, j - 1) + rat(i + 1, j + 1)) / 2; }
  }
  // (the coarser ring's normals at the even vertices: its central differences, two of this ring's cells either side, so past the rim they are the world's own relief at the ghost points)
  const ghost = new Map(), F = g.F, step = g.step, R = body.R;
  const Pa = (i, j) => {
    if (i >= 0 && j >= 0 && i < n && j < n) { const v = j * n + i; return [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; }
    const key = j * 64 + i + 4096;
    let q = ghost.get(key);
    if (!q) { const [d, hh] = latticeVertex(body, g, i, j), r = (R + hh) * 1000; q = [d[0] * r, d[1] * r, d[2] * r]; ghost.set(key, q); } // (a point past the rim is a lattice point of the level too: its height kept with the grids')
    return q;
  };
  const nT = new Float32Array(N * 3), ev = new Float32Array(N * 3);
  for (let j = 0; j < n; j += 2) for (let i = 0; i < n; i += 2) {
    const v = j * n + i, a = Pa(i - 2, j), b = Pa(i + 2, j), c = Pa(i, j - 2), d = Pa(i, j + 2);
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = d[0] - c[0], by = d[1] - c[1], bz = d[2] - c[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1, up = nx * g.dir[v * 3] + ny * g.dir[v * 3 + 1] + nz * g.dir[v * 3 + 2] < 0 ? -1 : 1;
    ev[v * 3] = (nx / l) * up; ev[v * 3 + 1] = (ny / l) * up; ev[v * 3 + 2] = (nz / l) * up;
  }
  const mixN = (a, b, v) => { let x = ev[a * 3] + ev[b * 3], y = ev[a * 3 + 1] + ev[b * 3 + 1], z = ev[a * 3 + 2] + ev[b * 3 + 2]; const l = Math.hypot(x, y, z) || 1; nT[v * 3] = x / l; nT[v * 3 + 1] = y / l; nT[v * 3 + 2] = z / l; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i, oi = i & 1, oj = j & 1;
    if (!oi && !oj) { nT[v * 3] = ev[v * 3]; nT[v * 3 + 1] = ev[v * 3 + 1]; nT[v * 3 + 2] = ev[v * 3 + 2]; }
    else if (oi && !oj) mixN(j * n + i - 1, j * n + i + 1, v);
    else if (!oi && oj) mixN((j - 1) * n + i, (j + 1) * n + i, v);
    else mixN((j - 1) * n + i - 1, (j + 1) * n + i + 1, v);
  }
  // (a stitched ring's odd rim vertices stand at the middle of the two beside them (ground.js stitched), not at the world's height there: the height the card reads for them is that middle's too, so the
  // surface its fragments take their depth on (gpu-ground-glsl.js, the chord's sagitta) is the one the coarser ring's edge makes there, and the two rings meet; land only, the sea's are pinned above)
  // (h itself stays the world's relief(): hD and hTD are the heights the shader is handed)
  let hD = h, hTD = hT;
  if (g.stitched) {
    hD = h.slice(); hTD = hT.slice();
    const pin = (v, a, b) => { if (!sea[v]) { hD[v] = (h[a] + h[b]) / 2; hTD[v] = hD[v]; } };
    for (let k = 1; k < n - 1; k += 2) { pin(k, k - 1, k + 1); pin((n - 1) * n + k, (n - 1) * n + k - 1, (n - 1) * n + k + 1); pin(k * n, (k - 1) * n, (k + 1) * n); pin(k * n + n - 1, (k - 1) * n + n - 1, (k + 1) * n + n - 1); }
  }
  return { h, rs, nv, hT, rT, nT, hD, hTD, depth: bed || (seabed && depth) ? depth : null };
}

/** The share of a ring's nearest distance the eye may move before the ring's frame records are made again (frameRecords). 0: every frame. */
export const HOLD_K = 0.0025;
/**
 * A ring's frame record (into out at row0 * DYN_TEXELS * 4: DYN_TEXELS texels a triangle): the grain's phase and whether the triangle is drawn, worked out in float64 as the processor
 * works them. vx: the ring's vertices eye-relative in meters (xyz); view { focal }; origin { Rm, u0, w0 } the grain's, as ground() lays it. The record:
 *   texel 0 (first grain's texel u, v at the triangle's first corner; the second grain's column and row there), all taken to 0..64
 *   texel 1 (the grain's u, v at the second and third corner, as offsets from the first)
 *   texel 2 (1 if the triangle is drawn: out of the finer ring's hole, facing the eye; the tile's size; whether the first grain's u and v are negative there)
 * view.rec: a second view's own name (the water's reflected view, water-reflect-view.js): its records and what they were made from are kept apart from the main view's (S.recBy[rec]),
 * into its own table (out), so the two views' holds don't undo each other every frame (they did: each made every ring's records afresh, the main view's too). view.dry: the all-water
 * triangles (the seabed, all three corners in the sea) are not drawn (the reflected view clips everything under the water away: they would be drawn and thrown away pixel by pixel).
 * Returns the number of triangles drawn.
 */
export function frameRecords(body, g, S, vx, view, origin, ringTile, out, row0) {
  const n = g.n, step = g.g / body.R, half = CELLS / 2, { Rm, u0, w0 } = origin, [hi0, hi1, hj0, hj1] = g.hole || [-1, -1, -1, -1];
  // (where the records are kept: the ring's own for the main view, a second view's under its name)
  const K = view.rec ? ((S.recBy ||= {})[view.rec] ||= {}) : S, dry = !!view.dry;
  // (the eye where it was, the same ring in the same rows of the same table, and everything the records read the same: the records are the last frame's, left where they are: a parked frame works out none)
  const owners = out.owners || (out.owners = new Map()), sg = K.recSig, seam = !!view.seam;
  if (sg && owners.get(row0) === S && sg.dry === dry && sg.out === out && sg.focal === view.focal && sg.seam === seam && sg.u0 === u0 && sg.w0 === w0 && sg.Rm === Rm && sg.ringTile === ringTile && sg.hole === `${hi0},${hi1},${hj0},${hj1}` && sg.vx.length === vx.length) {
    // (the eye moved less than a quarter percent of the ring's nearest distance since the records were made: its triangles' grain is the same (it is laid on the world, not the eye), their tile's step and
    // their facing are the same but for a few at an edge, which the depth test and a frame or two hide: the records are left. A ring a hundred meters out takes the eye's meter a frame; the nearest, a centimeter)
    let d2 = 0;
    for (let k = 0; k < 3; k++) { const d = vx[k] - sg.vx[k]; d2 += d * d; }
    let same = d2 <= sg.hold * sg.hold;
    if (same) for (let i = 3, L = vx.length; i < L; i += 3) { // (all the corners shifted by the same step, else the ring was made again: a turn of the world, a new grid)
      const e = Math.abs(vx[i] - sg.vx[i] - (vx[0] - sg.vx[0])) + Math.abs(vx[i + 1] - sg.vx[i + 1] - (vx[1] - sg.vx[1])) + Math.abs(vx[i + 2] - sg.vx[i + 2] - (vx[2] - sg.vx[2]));
      if (e > sg.hold * 0.1) { same = false; break; }
    }
    if (same) return sg.drawn;
  }
  let drawn = 0;
  // (the records are made into the ring's own copy (S.rec) and copied into the table's rows: a triangle's record is its grain laid on the world, its tile's step and whether it is drawn, so where
  // the last records were made with the same numbers but for the eye, a triangle whose tile and facing are what they were keeps its record, and only the others are worked out: most of a near
  // ring's, as the eye drives through it)
  const holeKey = `${hi0},${hi1},${hj0},${hj1}`, rs = K.recSoft, rec = (K.rec ||= new Float32Array(TRIS * DYN_TEXELS * 4));
  const keep = !!(rs && rs.dry === dry && rs.focal === view.focal && rs.seam === seam && rs.u0 === u0 && rs.w0 === w0 && rs.Rm === Rm && rs.ringTile === ringTile && rs.hole === holeKey);
  // (the ring's corners' grain coordinates before the tile's division, once a call, not three times a triangle; the arrays the loop reads in locals)
  const NV = n * n, U0 = (K.recU ||= new Float64Array(NV)), V0 = (K.recV ||= new Float64Array(NV));
  if (!keep) for (let i = 0; i < NV; i++) { U0[i] = (g.cu + ((i % n) - half) * step) * Rm - u0; V0[i] = (g.cv + (((i / n) | 0) - half) * step) * Rm - w0; }
  const skip = S.skip, cell = S.cell, idx = S.idx, dq = S.disp, nn = S.nn, tfs = S.tf, focal = view.focal, ST = S.T;
  for (let t = 0; t < TRIS; t++) {
    const o = t * DYN_TEXELS * 4, ci = cell[t * 2], cj = cell[t * 2 + 1];
    if (skip[t] || (ci >= hi0 && ci < hi1 && cj >= hj0 && cj < hj1) || (dry && ((ST[t * STAT_TEXELS * 4 + 11] | 0) & 56) === 56)) { rec[o + 8] = 0; rec[o + 9] = 0; rec[o + 10] = 0; rec[o + 11] = 0; continue; } // (all water, the sea's: or the finer ring's; or, in a dry view, a seabed triangle: its corners' sea bits, texel 2's w)
    const p = idx[t * 3], q = idx[t * 3 + 1], s2 = idx[t * 3 + 2], d9 = t * 9;
    // (a shore's water side is sunk: the processor's face test and distance read the sunk corners)
    const ax = vx[p * 3] + dq[d9], ay = vx[p * 3 + 1] + dq[d9 + 1], az = vx[p * 3 + 2] + dq[d9 + 2];
    // (facing away from the eye: the eye is at the origin; the seamless look's rings morph, so a triangle is let through to a margin past edge-on, its depth test hides the rest)
    const away = nn[t * 3] * ax + nn[t * 3 + 1] * ay + nn[t * 3 + 2] * az, la = Math.sqrt(ax * ax + ay * ay + az * az); // (sqrt of the sum, not Math.hypot: the same length, several times faster, and this runs for every triangle of every ring every frame)
    if (seam ? away > 0.3 * la : away > 0) { rec[o + 8] = 0; rec[o + 9] = 0; rec[o + 10] = 0; rec[o + 11] = 0; continue; }
    const bx = vx[q * 3] + dq[d9 + 3], by = vx[q * 3 + 1] + dq[d9 + 4], bz = vx[q * 3 + 2] + dq[d9 + 5], cx = vx[s2 * 3] + dq[d9 + 6], cy = vx[s2 * 3 + 1] + dq[d9 + 7], cz = vx[s2 * 3 + 2] + dq[d9 + 8];
    const dm = Math.min(la, Math.sqrt(bx * bx + by * by + bz * bz), Math.sqrt(cx * cx + cy * cy + cz * cz));
    const tile = tileFor(dm, focal, ringTile);
    drawn++;
    if (keep && rec[o + 8] === 1 && rec[o + 9] === tile) continue; // (drawn before at this tile: its record stands)
    const tf = tfs[t], sw = tf.sw, fu = tf.fu, fv = tf.fv, ou = tf.ou, ov = tf.ov;
    // (each corner's grain coordinates, the tile's division and the cell's turn: the same sums as the processor's, into locals)
    let u1 = U0[p] / tile * GRAIN, v1 = V0[p] / tile * GRAIN, u2 = U0[q] / tile * GRAIN, v2 = V0[q] / tile * GRAIN, u3 = U0[s2] / tile * GRAIN, v3 = V0[s2] / tile * GRAIN, x;
    if (sw) { x = u1; u1 = v1; v1 = x; x = u2; u2 = v2; v2 = x; x = u3; u3 = v3; v3 = x; }
    if (fu) { u1 = -u1; u2 = -u2; u3 = -u3; }
    if (fv) { v1 = -v1; v2 = -v2; v3 = -v3; }
    u1 += ou; v1 += ov; u2 += ou; v2 += ov; u3 += ou; v3 += ov;
    const m = tf.m;
    rec[o] = m64(u1); rec[o + 1] = m64(v1);
    rec[o + 2] = m64(m[0] * u1 + m[1] * v1 + m[4]); rec[o + 3] = m64(m[2] * u1 + m[3] * v1 + m[5]);
    rec[o + 4] = u2 - u1; rec[o + 5] = v2 - v1; rec[o + 6] = u3 - u1; rec[o + 7] = v3 - v1;
    // (the processor's texel is the whole part toward zero: for a triangle laid at negative texels, as a mirrored cell's, the next one up from the floor)
    rec[o + 8] = 1; rec[o + 9] = tile; rec[o + 10] = u1 + u2 + u3 < 0 ? 1 : 0; rec[o + 11] = v1 + v2 + v3 < 0 ? 1 : 0;
  }
  out.set(rec, row0 * DYN_TEXELS * 4); out.changed = true; // (changed: the rows must go to the card again, gpu-ground-draw.js)
  K.recSoft = { dry, focal: view.focal, seam, u0, w0, Rm, ringTile, hole: holeKey };
  // (the ring's nearest corner, m: how far the eye may go before the records are made again: a quarter percent of it; 0 where the eye is in the ring's own cells)
  let near2 = Infinity;
  for (let i = 0, L = vx.length; i < L; i += 3) { const d = vx[i] * vx[i] + vx[i + 1] * vx[i + 1] + vx[i + 2] * vx[i + 2]; if (d < near2) near2 = d; }
  K.recSig = { out, dry, focal: view.focal, seam, u0, w0, Rm, ringTile, hole: holeKey, vx: Float64Array.from(vx), drawn, hold: Math.sqrt(near2) * HOLD_K };
  owners.set(row0, S);
  return drawn;
}

/** Whether a ring holds any water (a vertex in the sea, in a river): the card draws it as the processor's mesh does (the shore's water side sunk, the all-water triangles left to the sea) with its own water look (gpu-coast, stage 3b). */
export const wetRing = (S) => S.wet;

/**
 * The block for a frame (into out). c: render.js ground()'s numbers { body, eyeB, grids, fB, rB, uB, Lb, atmo, hazeC, dust, hor, air, lamps, landC }, view { W, H, focal }, plan
 * { slots: [{ g, S }] with the grid's layer }. Every number is worked out in float64 and handed small: a ring's middle eye-relative, in meters.
 */
export function packGround(c, view, plan, out = new Float32Array(GROUND_FLOATS)) {
  out.fill(0);
  const put = (j, a = 0, b = 0, d = 0, e = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = d; out[k + 3] = e; };
  const { body, eyeB, atmo, air } = c;
  const el = Math.hypot(eyeB[0], eyeB[1], eyeB[2]) || 1, eyeF = faceOf([eyeB[0] / el, eyeB[1] / el, eyeB[2] / el]);
  put(SH.VIEW, view.W, view.H, view.focal, view.fx || 0); // (w: the card's own light, bit 1 the lamps' pools per pixel, bit 2 the clouds' shadows: gpu-ground-glsl.js)
  put(SH.CF, ...c.fB); put(SH.CR, ...c.rB); put(SH.CU, ...c.uB);
  put(SH.LB, c.Lb[0], c.Lb[1], c.Lb[2], atmo || 0);
  const here = !!(air && air.b === body);
  put(SH.HZ, c.hor, atmo ? atmo * 0.8 * (here ? Math.max(0.15, air.k / atmo) : 0.4) : 0, c.dust || 0, atmo ? 1 : 0);
  const hk = here ? air.k : 0.5, hc = c.hazeC || [0, 0, 0];
  put(SH.HZC, hc[0] * hk, hc[1] * hk, hc[2] * hk, 0);
  put(SH.LAND, ...c.landC, 0);
  const bs = body.basis || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], rk = c.rock || [110, 100, 90];
  put(SH.BAS1, ...bs[0]); put(SH.BAS2, ...bs[1]); put(SH.BAS3, ...bs[2]);
  put(SH.MAPK, view.hi ? 1 : 0, (body.relief || 0) * 1000, body.b && body.b.type === 'earth_like' ? 1 : 0, body.b && body.b.type === 'water_world' ? 1 : 0);
  put(SH.ROCK, rk[0], rk[1], rk[2], 0);
  // the ball's aerial perspective (aerial-glsl.js), so the mesh meets it at the handoff: the haze where the ball has one (a world with seas and air: beta the air's optical depth per meter, its sky and the sky's
  // strength: render.js ground()'s aer), the eye's height and the ground's under it over the sea's level (m), the ball's limb and air's rim colors, and the grain's mean (the crisp look keeps the mean of the ground)
  const ae = c.aer || {};
  put(SH.AER0, ae.beta || 0, ae.skyA || 0, ae.zE || 0, ae.zG || 0);
  put(SH.AER1, ...(ae.skyC || [0, 0, 0]), ae.atmo || 0);
  put(SH.AER2, ...(ae.limb || [0, 0, 0]), ae.limb ? 1 : 0);
  put(SH.AER3, ...(ae.rimC || [0, 0, 0]), grainMean(body));
  const lamps = c.lamps || [];
  put(SH.NL, Math.min(MAX_LAMPS, lamps.length));
  for (let i = 0; i < Math.min(MAX_LAMPS, lamps.length); i++) { const l = lamps[i]; put(SH.LAMPS + 2 * i, l.p[0], l.p[1], l.p[2], l.range); put(SH.LAMPS + 2 * i + 1, l.d[0], l.d[1], l.d[2], l.k); }
  plan.slots.forEach(({ S, layer }, k) => {
    put(SH.GRIDS + k, (S.Pc[0] - eyeB[0]) * 1000, (S.Pc[1] - eyeB[1]) * 1000, (S.Pc[2] - eyeB[2]) * 1000, layer);
    const R = S.ring || ringOf(S.Pc);
    put(SH.RING + k, ...R.dir, R.invR); put(SH.RING + MAX_GRIDS + k, ...R.K, 0); put(SH.RING + 2 * MAX_GRIDS + k, ...R.off, 1 / R.invR - body.R * 1000); // (w: the ring's middle's height over the sea's level, m: the fragment's depth on the surface, gpu-ground-glsl.js)
    const g = plan.slots[k].g;
    if (g.F && eyeF) {
      // (the seamless look: where the eye is among the ring's cells, in the cube face's own coordinates, as the grids' windows are laid; and, for the finest ring, how many cells high: it is given up for a
      // coarser one at 23.6 and put back at 11.8 (ground.js baseCell), and fades into the coarser lattice between, so the swap shows nothing. The top one, held at 4 km a cell, is never swapped)
      const hi = !g.hole && g.g < 3.99;
      put(SH.MORPH + k, (eyeF.u - g.cu) / g.step, (eyeF.v - g.cv) / g.step, hi ? Math.max(0.0005, c.overG ?? 0) / g.g : -1, g.g * 1000);
    }
  });
  return out;
}

/** How bright the grain leaves a pixel on average: the mean of the first texture times the second's, over 128 squared (below 1: the textures darken the ground; the card's crisp look takes it back out). */
const grainMeans = new Map();
export function grainMean(body) {
  const type = (body && body.b && body.b.type) || 'rocky';
  let m = grainMeans.get(type);
  if (m === undefined) {
    const mean = (g) => { let t = 0; for (let i = 0; i < g.data.length; i++) t += g.data[i]; return t / g.data.length; };
    m = (mean(grainFor(type)) * mean(grainBroad(type))) / 16384;
    grainMeans.set(type, m);
  }
  return m;
}

// ───────── the rocks and the plants ─────────
/** A rock shape's row: its corners (the 2N + 1 of rocks.js), its facets' tints, its header (N, the crown's height). Into out (SHAPE_W texels of 4). */
export function packShape(rk, out) {
  out.fill(0);
  rk.verts.forEach((v, k) => { out[k * 4] = v[0]; out[k * 4 + 1] = v[1]; out[k * 4 + 2] = v[2]; });
  rk.tint.forEach((t, k) => { const o = (SHAPE_TINT + k) * 4; out[o] = t[0]; out[o + 1] = t[1]; out[o + 2] = t[2]; });
  out[SHAPE_HEAD * 4] = rk.N; out[SHAPE_HEAD * 4 + 1] = rk.peak; out[SHAPE_HEAD * 4 + 2] = rk.s0;
  return out;
}

/** The table of rock shapes (the card holds it; this is its bookkeeping): a shape's row by the rock's key, the least recently drawn given up where the table is full. */
export class ShapeTable {
  constructor(cap = MAX_SHAPES) { this.cap = cap; this.map = new Map(); this.used = new Int32Array(cap).fill(-1); this.keys = new Array(cap).fill(null); this.n = 0; this.frame = 0; }
  begin() { this.frame++; }
  /** The row for a key, and whether it needs filling (new). -1 where the table can't hold it (every row used this frame). */
  slot(key) {
    let s = this.map.get(key);
    if (s !== undefined) { this.used[s] = this.frame; return { slot: s, fresh: false }; }
    if (this.n < this.cap) s = this.n++;
    else {
      s = -1; let best = this.frame;
      for (let k = 0; k < this.cap; k++) if (this.used[k] < best) { best = this.used[k]; s = k; }
      if (s < 0) return { slot: -1, fresh: false };
      this.map.delete(this.keys[s]);
    }
    this.map.set(key, s); this.keys[s] = key; this.used[s] = this.frame;
    return { slot: s, fresh: true };
  }
}

/** The instance table of rocks: for each, the place (eye-relative meters), the slot, the facets' own axes, the near flag, its grain tile and offsets, its base color (into out, INST_TEXELS texels a rock). */
export function packRock(r, slot, out, k) {
  const o = k * INST_TEXELS * 4, it = r.it;
  out[o] = r.rel[0]; out[o + 1] = r.rel[1]; out[o + 2] = r.rel[2]; out[o + 3] = slot;
  // (w: 0 for the far shape, else the near shape's weight and the size it has grown to, one number: size's 255ths times 256, plus the weight's: the seamless look's morph and growth)
  out[o + 4] = it.east[0]; out[o + 5] = it.east[1]; out[o + 6] = it.east[2]; out[o + 7] = r.sc === undefined ? (r.near ? 1 : 0) : Math.max(1, Math.round(r.sc * 255)) * 256 + (r.near ? Math.max(1, Math.round((r.w ?? 1) * 255)) : 0);
  out[o + 8] = it.north[0]; out[o + 9] = it.north[1]; out[o + 10] = it.north[2]; out[o + 11] = r.tile;
  out[o + 12] = it.nn[0]; out[o + 13] = it.nn[1]; out[o + 14] = it.nn[2]; out[o + 15] = it.h2 * 64;
  out[o + 16] = r.c0[0]; out[o + 17] = r.c0[1]; out[o + 18] = r.c0[2]; out[o + 19] = it.h1 * 64;
}
/** The instance table of plants: place and size, axes and the blade's turn, the color; a tree flag. */
export function packPlant(p, out, k) {
  const o = k * INST_TEXELS * 4;
  out[o] = p.rel[0]; out[o + 1] = p.rel[1]; out[o + 2] = p.rel[2]; out[o + 3] = p.s0;
  out[o + 4] = p.east[0]; out[o + 5] = p.east[1]; out[o + 6] = p.east[2]; out[o + 7] = p.tree ? 1 : 0;
  out[o + 8] = p.north[0]; out[o + 9] = p.north[1]; out[o + 10] = p.north[2]; out[o + 11] = p.a;
  out[o + 12] = p.nn[0]; out[o + 13] = p.nn[1]; out[o + 14] = p.nn[2]; out[o + 15] = 0;
  out[o + 16] = p.c[0]; out[o + 17] = p.c[1]; out[o + 18] = p.c[2]; out[o + 19] = 0;
}

/**
 * The frame's plan: each ring's static data (made once, kept on the grid's memo: a stitched ring, whose rim the coarser ring pins, is its own), its vertices eye-relative, and whether the
 * card can draw it. c: render.js ground()'s numbers { body, tex, grids, eyeB, nearAlt, rockC }. { ok, reason, slots: [{ g, S, vx, ringTile }] }.
 */
/**
 * The lamps the block takes (at most max, MAX_LAMPS), where more are handed over: those whose pools come nearest the eye (a lamp's distance from it, eye-relative meters as the
 * ground's numbers hold them, less its range), in the order given among the rest. More lamps than the block holds used to send the whole ground to the processor, the frame read
 * back for it (a speeders' race at its grid: a hover glow under each racer near, the headlight, the ship's landing light); now the farthest pools are left out, as the sea leaves
 * them (sea-draw.js: its first SEA_LAMP.max). Pure.
 */
export function nearestLamps(lamps, max = MAX_LAMPS) {
  if (!lamps || lamps.length <= max) return lamps || [];
  const reach = (l) => Math.max(0, Math.hypot(l.p[0], l.p[1], l.p[2]) - (l.range || 0));
  return lamps.map((l, i) => ({ l, i, d: reach(l) })).sort((a, b) => a.d - b.d || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i).map((x) => x.l);
}

/** Where a grid's statics are kept (with the grid, by the look: ground.js groundMemo's), and the key. */
const staticsSlot = (c, g) => [(groundMemo(c.body, g, c.nearAlt).gpu ??= {}), (g.stitched ? 1 : 0) + (c.crisp ? 2 : 0) + (c.crisp && c.seabed ? 4 : 0)];
/** A grid's statics for the plan c ({ body, tex, nearAlt, rockC, crisp, seabed }): the kept ones, else made now (make) or null. A job made ahead and not finished is finished now. */
export function staticsOf(c, g, make = false) {
  const [G, k] = staticsSlot(c, g);
  if (G[k]) return G[k];
  if (!make) return null;
  const pend = G[`job${k}`];
  if (pend) { delete G[`job${k}`]; for (;;) { const r = pend.next(); if (r.done) return (G[k] = r.value); } }
  return (G[k] = staticTris(c.body, c.tex, g, c.nearAlt, c.rockC, !!c.crisp, !!(c.crisp && c.seabed)));
}
/**
 * The statics of the grids an eye will want next, made ahead of it a slice at a time until `until` (performance.now() ms): grids (ground.js groundGridsAhead's), in order, the nearest first. True when all
 * of them are made. Kept where the plan finds them (staticsOf), so the frame that crosses into them makes none.
 */
export function staticsAhead(c, grids, until) {
  for (const g of grids) {
    const [G, k] = staticsSlot(c, g);
    if (G[k]) continue;
    const job = (G[`job${k}`] ||= staticTrisGen(c.body, c.tex, g, c.nearAlt, c.rockC, !!c.crisp, !!(c.crisp && c.seabed)));
    for (;;) {
      const r = job.next();
      if (r.done) { G[k] = r.value; delete G[`job${k}`]; break; }
      if (performance.now() >= until) return false;
    }
  }
  return true;
}

export function planGround(c) {
  const no = (reason) => ({ ok: false, reason, slots: [] });
  const { body, grids, eyeB } = c;
  if (!body || !body.relief) return no('no relief');
  if (grids.length > MAX_GRIDS) return no('too many rings');
  if ((c.lamps || []).length > MAX_LAMPS) return no(`more than ${MAX_LAMPS} lamps`);
  const slots = [];
  for (const g of grids) {
    const S = staticsOf(c, g, true);
    const n = g.n, vx = new Float64Array(n * n * 3), P = g.pos;
    for (let i = 0; i < n * n; i++) { vx[i * 3] = (P[i * 3] - eyeB[0]) * 1000; vx[i * 3 + 1] = (P[i * 3 + 1] - eyeB[1]) * 1000; vx[i * 3 + 2] = (P[i * 3 + 2] - eyeB[2]) * 1000; }
    slots.push({ g, S, vx, ringTile: pow2(g.g * 4000) });
  }
  return { ok: true, reason: '', slots };
}

/**
 * Whether the card draws this frame's ground, and why not. c: render.js ground()'s numbers (above) with `statics`: the rings' static data made (staticTris, kept with the grids). The
 * test is cheap once the static data are there: no ring may hold water, the lamps must fit, the rings fit the block.
 */
export function canDrawGround(c, statics) {
  const no = (reason) => ({ ok: false, reason });
  if (!c.body || !c.body.relief) return no('no relief');
  if (c.grids.length > MAX_GRIDS) return no('too many rings');
  if ((c.lamps || []).length > MAX_LAMPS) return no(`more than ${MAX_LAMPS} lamps`);
  return { ok: true, reason: '' };
}


/** How many of a ring's triangles stand out of the sea (not all three corners in it, nor left to the sea's pass): 0 for a ring all open water, whose seabed the water's reflected view clips away whole
 *  (water-reflect-view.js: its ground is not drawn where no ring has one). Counted once a ring's statics. */
export function dryTris(S) {
  if (S.dryTris !== undefined) return S.dryTris;
  let n = 0;
  for (let t = 0; t < TRIS; t++) if (!S.skip[t] && ((S.T[t * STAT_TEXELS * 4 + 11] | 0) & 56) !== 56) n++;
  return (S.dryTris = n);
}
